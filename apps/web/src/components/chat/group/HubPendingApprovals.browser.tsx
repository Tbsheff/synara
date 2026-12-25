import { ApprovalRequestId, ThreadId } from "@synara/contracts";
import { page, userEvent } from "vitest/browser";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { useComposerDraftStore } from "../../../composerDraftStore";
import { useStore } from "../../../store";
import { makeActivity, makeState, makeThread } from "../../../storeTestFixtures";
import { resetRetainedThreadDetailSubscriptionsForTests } from "../../../threadDetailSubscriptionRetention";

const harness = vi.hoisted(() => ({
  respond: vi.fn(async () => undefined),
  answer: vi.fn(async (_input: unknown) => undefined),
}));
vi.mock("../respondToThreadApproval", () => ({ respondToThreadApproval: harness.respond }));
vi.mock("../respondToThreadUserInput", () => ({ respondToThreadUserInput: harness.answer }));
import { HubPendingApprovals } from "./HubPendingApprovals";

const workerId = ThreadId.makeUnsafe("hub-worker");
const requestId = ApprovalRequestId.makeUnsafe("hub-request");
const worker = makeThread({
  id: workerId,
  title: "Test worker",
  runtimeMode: "approval-required",
  hasPendingApprovals: true,
  activities: [
    makeActivity({
      kind: "approval.requested",
      payload: {
        requestId,
        requestKind: "command",
        lifecycleGeneration: "generation-1",
        detail: 'Bash: {"command":"pwd"}',
      },
    }),
  ],
});

describe("HubPendingApprovals", () => {
  beforeEach(() => {
    harness.respond.mockReset();
    harness.respond.mockResolvedValue(undefined);
    resetRetainedThreadDetailSubscriptionsForTests();
    useStore.setState(makeState(worker));
  });

  it.each([
    ["Approve once", "accept"],
    ["Always allow this session", "acceptForSession"],
    ["Decline", "decline"],
    ["Cancel turn", "cancel"],
  ])("sends %s to the worker, only after a user action", async (label, decision) => {
    const open = vi.fn();
    const screen = await render(<HubPendingApprovals threadIds={[workerId]} onOpenThread={open} />);
    try {
      await expect.element(page.getByText("pwd", { exact: true })).toBeInTheDocument();
      expect(harness.respond).not.toHaveBeenCalled();
      await page.getByRole("button", { name: "Test worker", exact: true }).click();
      expect(open).toHaveBeenCalledWith(workerId);
      await page.getByRole("button", { name: new RegExp(label) }).click();
      expect(harness.respond).toHaveBeenCalledWith({
        threadId: workerId,
        requestId,
        decision,
        lifecycleGeneration: "generation-1",
        requestKind: "command",
        runtimeMode: "approval-required",
      });
    } finally {
      await screen.unmount();
    }
  });

  it("keeps separate workers actionable and removes a request resolved in its thread", async () => {
    const secondId = ThreadId.makeUnsafe("second-worker");
    const other = makeThread({ ...worker, id: secondId, title: "Second worker" });
    const state = makeState(worker);
    const secondState = makeState(other);
    useStore.setState({
      ...state,
      threadIds: [workerId, secondId],
      threadShellById: { ...state.threadShellById, ...secondState.threadShellById },
      activityIdsByThreadId: {
        ...state.activityIdsByThreadId,
        ...secondState.activityIdsByThreadId,
      },
      activityByThreadId: { ...state.activityByThreadId, ...secondState.activityByThreadId },
    });
    const screen = await render(
      <HubPendingApprovals threadIds={[workerId, secondId, workerId]} onOpenThread={vi.fn()} />,
    );
    try {
      await expect
        .element(page.getByRole("button", { name: /Approve once/ }).nth(1))
        .toBeInTheDocument();
      useStore.setState((current) => ({
        threadShellById: {
          ...current.threadShellById,
          [workerId]: { ...current.threadShellById![workerId]!, hasPendingApprovals: false },
        },
      }));
      await expect
        .element(page.getByRole("button", { name: "Test worker", exact: true }))
        .not.toBeInTheDocument();
      await page.getByRole("button", { name: /Approve once/ }).click();
      expect(harness.respond).toHaveBeenCalledWith(
        expect.objectContaining({ threadId: secondId, requestId }),
      );
    } finally {
      await screen.unmount();
    }
  });

  it("finds a new worker before indexing, and hands its approval display to the open pane", async () => {
    const onOpenThread = vi.fn();
    const section = (openWorkerThreadId: ThreadId | null) => (
      <HubPendingApprovals
        threadIds={[]}
        hubProjectId={worker.projectId}
        coordinatorThreadId={ThreadId.makeUnsafe("coordinator")}
        openWorkerThreadId={openWorkerThreadId}
        onOpenThread={onOpenThread}
      />
    );
    const screen = await render(section(null));
    const approval = page.getByText("pwd", { exact: true });
    try {
      await expect.element(approval).toBeInTheDocument();
      await screen.rerender(section(workerId));
      await expect.element(approval).not.toBeInTheDocument();
      await screen.rerender(section(null));
      await expect.element(approval).toBeInTheDocument();
    } finally {
      await screen.unmount();
    }
  });
});

describe("Hub decisions", () => {
  const asking = makeThread({
    id: workerId,
    title: "Test worker",
    hasPendingUserInput: true,
    activities: [
      makeActivity({
        kind: "user-input.requested",
        payload: {
          requestId,
          lifecycleGeneration: "generation-1",
          questions: [
            {
              id: "scope",
              header: "Scope",
              question: "Which pages?",
              options: [
                { label: "Sign-in only (Recommended)", description: "Ships today." },
                { label: "Every page", description: "Takes a week." },
              ],
            },
            {
              id: "name",
              header: "Name",
              question: "What should the branch be called?",
              options: [],
            },
          ],
        },
      }),
    ],
  });

  beforeEach(() => {
    harness.answer.mockReset();
    harness.answer.mockResolvedValue(undefined);
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
    resetRetainedThreadDetailSubscriptionsForTests();
    useStore.setState(makeState(asking));
  });

  it("takes a letter key, then typed text, and sends one answer set without typing leaking in", async () => {
    await render(
      <div>
        <HubPendingApprovals threadIds={[workerId]} onOpenThread={vi.fn()} />
        <textarea aria-label="Message" />
      </div>,
    );
    await page.getByRole("textbox", { name: "Message" }).click();
    await userEvent.keyboard("b");
    await expect
      .element(page.getByRole("button", { name: /Every page/ }))
      .toHaveAttribute("aria-pressed", "false");

    await page.getByRole("button", { name: "Test worker", exact: true }).click();
    await userEvent.keyboard("b");
    const name = page.getByRole("textbox", { name: "Answer: What should the branch be called?" });
    await name.fill("sign-in");
    expect(harness.answer).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => harness.answer.mock.calls.length).toBe(1);
    expect(harness.answer).toHaveBeenCalledWith({
      threadId: workerId,
      requestId,
      answers: { scope: "Every page", name: "sign-in" },
      lifecycleGeneration: "generation-1",
    });
  });

  it("keeps the answer on screen when sending fails", async () => {
    harness.answer.mockRejectedValue(new Error("Connection interrupted"));
    await render(<HubPendingApprovals threadIds={[workerId]} onOpenThread={vi.fn()} />);
    await page.getByRole("button", { name: /Sign-in only/ }).click();
    const name = page.getByRole("textbox", { name: "Answer: What should the branch be called?" });
    await name.fill("sign-in");
    await page.getByRole("button", { name: "Send answer" }).click();
    await expect.poll(() => harness.answer.mock.calls.length).toBe(1);
    await expect.element(page.getByRole("button", { name: "Send answer" })).toBeEnabled();
    await expect.element(name).toHaveValue("sign-in");
  });
});
