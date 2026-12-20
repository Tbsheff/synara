import { ApprovalRequestId, MessageId, ThreadId, TurnId } from "@synara/contracts";
import { ASYNC_USER_INPUT_ALREADY_ANSWERED } from "@synara/shared/asyncUserInput";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "vitest-browser-react";

import { useComposerDraftStore, type QueuedComposerTurn } from "../../composerDraftStore";
import { resetComposerDraftStore } from "../../composerDraftStoreTestFixtures";
import {
  getQueuedComposerAutoDispatchRetryDelay,
  resetQueuedComposerDrainForTests,
} from "../../lib/queuedComposerDrain";
import { useStore } from "../../store";
import { initialState } from "../../storeState";
import { makeActivity, makeState, makeThread } from "../../storeTestFixtures";
import type { ChatMessage } from "../../types";
import { useAsyncUserInputResponse } from "./useAsyncUserInputResponse";
import { useChatPendingInteractions } from "./useChatPendingInteractions";
import { useChatQueuedTurns } from "./useChatQueuedTurns";
import { useChatTurnExecution } from "./useChatTurnExecution";

const nativeApiMocks = vi.hoisted(() => ({
  dispatchCommand: vi.fn(),
  subscribeThread: vi.fn(),
  settleTurnDispatch: vi.fn(),
}));

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => ({
    orchestration: {
      dispatchCommand: nativeApiMocks.dispatchCommand,
      subscribeThread: nativeApiMocks.subscribeThread,
      settleTurnDispatch: nativeApiMocks.settleTurnDispatch,
    },
  }),
  ensureNativeApi: () => ({
    orchestration: {
      dispatchCommand: nativeApiMocks.dispatchCommand,
      subscribeThread: nativeApiMocks.subscribeThread,
      settleTurnDispatch: nativeApiMocks.settleTurnDispatch,
    },
  }),
}));

const THREAD_ID = ThreadId.makeUnsafe("thread-protection-browser");
const TURN_ID = TurnId.makeUnsafe("turn-protection-browser");

function makeQueuedTurn(id: string, prompt = id): QueuedComposerTurn {
  return {
    id,
    kind: "chat",
    createdAt: "2026-03-13T12:00:00.000Z",
    previewText: prompt,
    prompt,
    images: [],
    files: [],
    assistantSelections: [],
    browserAnnotations: [],
    terminalContexts: [],
    fileComments: [],
    pastedTexts: [],
    pullRequestContexts: [],
    skills: [],
    mentions: [],
    selectedProvider: "codex",
    selectedModel: "gpt-5",
    selectedPromptEffort: null,
    modelSelection: { provider: "codex", model: "gpt-5" },
    runtimeMode: "full-access",
    interactionMode: "default",
    envMode: "local",
  };
}

describe("composer draft, queue, and answer protection hooks", () => {
  beforeEach(() => {
    resetComposerDraftStore();
    resetQueuedComposerDrainForTests();
    useStore.setState(initialState);
    nativeApiMocks.dispatchCommand.mockReset();
    nativeApiMocks.subscribeThread.mockReset();
    nativeApiMocks.settleTurnDispatch.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetComposerDraftStore();
    resetQueuedComposerDrainForTests();
    useStore.setState(initialState);
  });

  it("stashes unsent draft text on Edit and does not charge automatic retries on manual Steer failures (S1-54, S1-57)", async () => {
    const queued = makeQueuedTurn("queued-1", "first");
    const store = useComposerDraftStore.getState();
    store.enqueueQueuedTurn(THREAD_ID, queued);
    store.setPrompt(THREAD_ID, "unsent draft");

    const thread = makeThread({
      id: THREAD_ID,
      modelSelection: queued.modelSelection,
      session: {
        provider: "codex",
        status: "running",
        orchestrationStatus: "running",
        activeTurnId: TURN_ID,
        createdAt: "2026-03-13T12:00:00.000Z",
        updatedAt: "2026-03-13T12:00:00.000Z",
      },
      latestTurn: {
        turnId: TURN_ID,
        state: "running",
        requestedAt: "2026-03-13T12:00:00.000Z",
        startedAt: "2026-03-13T12:00:00.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
    });
    useStore.setState(makeState(thread));

    const sendMock = vi.fn(async () => false);
    const { result, rerender } = await renderHook(
      (props?: { activeThread: typeof thread }) => {
        const activeThread = props?.activeThread ?? thread;
        return useChatQueuedTurns({
          threadId: THREAD_ID,
          queuedComposerTurns:
            useComposerDraftStore.getState().draftsByThreadId[THREAD_ID]?.queuedTurns ?? [],
          activeThread,
          promptRef: { current: "unsent draft" },
          clearComposerDraftContent: store.clearComposerContent,
          setComposerDraftPrompt: store.setPrompt,
          setDraftThreadContext: store.setDraftThreadContext,
          addComposerImagesToDraft: () => 0,
          addComposerFilesToDraft: () => 0,
          addComposerAssistantSelectionToDraft: () => false,
          addComposerDraftBrowserAnnotations: () => 0,
          addComposerFileCommentToDraft: () => false,
          addComposerTerminalContextsToDraft: () => undefined,
          addComposerPastedTextsToDraft: () => undefined,
          addComposerPullRequestContextsToDraft: () => undefined,
          updateSelectedComposerSkills: () => undefined,
          updateSelectedComposerMentions: () => undefined,
          setRestoredQueuedSourceProposedPlan: store.setRestoredSourceProposedPlan,
          setComposerDraftModelSelection: store.setModelSelection,
          setComposerDraftRuntimeMode: store.setRuntimeMode,
          setComposerDraftInteractionMode: store.setInteractionMode,
          setComposerDraftComputerControlMode: store.setComputerControlMode,
          setComposerDraftComputerControl: store.setEnableComputerControl,
          setComposerCursor: () => undefined,
          setComposerTrigger: () => undefined,
          scheduleComposerFocus: () => undefined,
          removeQueuedComposerTurnFromDraft: store.removeQueuedTurn,
          lateComposerSendHandlersRef: {
            current: {
              send: sendMock,
              submitPlanFollowUp: vi.fn(async () => false),
              advanceActivePendingUserInput: () => false,
              handleStandaloneSlashCommand: vi.fn(async () => false),
            },
          },
          insertQueuedComposerTurn: store.insertQueuedTurn,
          phase: "running",
          localDispatch: null,
          isLocalDraftThread: false,
          activeLatestTurn: activeThread.latestTurn,
          isConnecting: false,
          activePendingApproval: null,
          activePendingProgress: null,
          pendingUserInputs: [],
          sendInFlightRef: { current: false },
          sendPreflightInFlightRef: { current: false },
        });
      },
      { initialProps: { activeThread: thread } },
    );

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await result.current.onSteerQueuedComposerTurn(queued);
    }
    expect(getQueuedComposerAutoDispatchRetryDelay(THREAD_ID, queued.id)).toBeUndefined();

    const erroredThread = makeThread({
      ...thread,
      session: {
        ...thread.session!,
        status: "ready",
        orchestrationStatus: "ready",
        activeTurnId: undefined,
      },
      latestTurn: { ...thread.latestTurn!, state: "error" },
    });
    useStore.setState(makeState(erroredThread));
    await rerender({ activeThread: erroredThread });
    result.current.onResumeQueuedComposerTurns();
    expect(getQueuedComposerAutoDispatchRetryDelay(THREAD_ID, queued.id)).toBeUndefined();

    result.current.onEditQueuedComposerTurn(queued);
    const draftAfterEdit = useComposerDraftStore.getState().draftsByThreadId[THREAD_ID];
    expect(draftAfterEdit?.prompt).toBe("first");
    expect(draftAfterEdit?.queueEditSavedDraft?.prompt).toBe("unsent draft");
  });

  it("removes a rejected optimistic user bubble even when the user already typed a new draft (S1-58)", async () => {
    const thread = makeThread({ id: THREAD_ID });
    useStore.setState(makeState(thread));
    let optimisticMessages: ChatMessage[] = [];
    const setOptimisticUserMessages = vi.fn(
      (updater: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => {
        optimisticMessages = typeof updater === "function" ? updater(optimisticMessages) : updater;
      },
    );
    nativeApiMocks.dispatchCommand.mockImplementationOnce(async () => {
      useComposerDraftStore.getState().setPrompt(THREAD_ID, "second draft");
      throw new Error("Definite server rejection");
    });

    const { result } = await renderHook(() =>
      useChatTurnExecution({
        threadId: THREAD_ID,
        isServerThread: true,
        isLocalDraftThread: false,
        settings: { fetchBeforeCreatingWorktree: false } as never,
        threadNotes: "",
        prepareProviderHandoffForSend: async () => undefined,
        createWorktreeMutation: { mutateAsync: vi.fn() } as never,
        runProjectScript: vi.fn(async () => null),
        persistThreadSettingsForNextTurn: vi.fn(async () => undefined),
        rememberCustomBinaryPathForDispatch: () => undefined,
        setStoreThreadWorkspace: () => undefined,
        setSettledThreadBranchWarningDismissedThreadId: () => undefined,
        setQueuedSteerGate: () => undefined,
        planSidebarDismissedForTurnRef: { current: null },
        setPlanSidebarOpen: () => undefined,
        setOptimisticUserMessages,
        setThreadError: () => undefined,
        sendInFlightRef: { current: false },
        localDispatchState: {
          clearLocalDispatchWorktreeSetup: () => undefined,
          beginLocalDispatch: () => undefined,
          armLocalDispatchAckFallback: () => undefined,
          failLocalDispatchWorktreeSetup: () => undefined,
          worktreeSetupResolutionRef: { current: null },
          scheduleFailedWorktreeSetupDispatchReset: () => undefined,
          resetLocalDispatch: () => undefined,
        } as never,
        draftState: {
          setRestoredQueuedSourceProposedPlan: () => undefined,
          promptRef: { current: "" },
          setComposerCursor: () => undefined,
          setComposerTrigger: () => undefined,
          discardPromptHistoryNavigationForComposerMutation: () => undefined,
        } as never,
        automationState: {
          activeThreadIdRef: { current: THREAD_ID },
        } as never,
        composerReferences: {
          updateSelectedComposerSkills: () => undefined,
          updateSelectedComposerMentions: () => undefined,
        } as never,
      }),
    );

    const messageId = MessageId.makeUnsafe("optimistic-rejected-msg");
    optimisticMessages = [
      {
        id: messageId,
        role: "user",
        text: "first",
        createdAt: "2026-03-13T12:00:00.000Z",
        streaming: false,
      },
    ];
    const ok = await result.current({
      nextThreadEnvMode: "local",
      nextThreadBranch: null,
      nextThreadWorktreePath: null,
      nextAssociatedWorktreePath: null,
      nextAssociatedWorktreeBranch: null,
      nextAssociatedWorktreeRef: null,
      api: {
        orchestration: {
          dispatchCommand: nativeApiMocks.dispatchCommand,
          settleTurnDispatch: nativeApiMocks.settleTurnDispatch,
        },
      } as never,
      targetProjectCwdForSend: "/repo",
      threadIdForSend: THREAD_ID,
      worktreeSetupResolution: null,
      baseBranchForWorktree: null,
      worktreeCopiesLocalChanges: false,
      worktreeSetupScriptName: null,
      selectedModelSelectionForSend: thread.modelSelection,
      selectedModelForSend: thread.modelSelection.model,
      targetProjectDefaultModelSelectionForSend: thread.modelSelection,
      targetProjectIdForSend: thread.projectId,
      title: "first",
      nextRuntimeModeForSend: "full-access",
      interactionModeForSend: "default",
      nextThreadWorkingDirectory: null,
      activeThread: thread,
      targetProjectKindForSend: "project",
      setupScriptForWorktree: null,
      messageCreatedAt: "2026-03-13T12:00:00.000Z",
      turnAttachmentsPromise: Promise.resolve({
        attachments: [],
        cleanup: async () => undefined,
        commit: () => undefined,
        runWithDispatch: (dispatch) => dispatch([]),
      }),
      messageIdForSend: messageId,
      outgoingMessageText: "first",
      mentionedSkillsForSend: [],
      mentionedPluginMentionsForSend: [],
      dispatchMode: "queue",
      sourceProposedPlanForSend: undefined,
      shouldResumeSettledLocalThread: false,
      currentActiveGitBranchForSend: null,
      queuedChatTurn: null,
      turnDispatchSettings: {
        modelSelection: thread.modelSelection,
        providerOptions: undefined,
        enableComputerControl: false,
        computerControlMode: "off",
        computerControlGeneration: 0,
        assistantDeliveryMode: "streaming",
        runtimeMode: "full-access",
        interactionMode: "default",
        envMode: "local",
      },
      content: {
        prompt: "first",
        images: [],
        files: [],
        assistantSelections: [],
        browserAnnotations: [],
        fileComments: [],
        terminalContexts: [],
        pastedTexts: [],
        pullRequestContexts: [],
        skills: [],
        mentions: [],
      },
    });

    expect(ok).toBe(false);
    expect(useComposerDraftStore.getState().draftsByThreadId[THREAD_ID]?.prompt).toBe(
      "second draft",
    );
    expect(optimisticMessages).toEqual([]);
  });

  it("keeps the latest custom text when an auto-advance override arrives after typing (S1-66)", async () => {
    const requestId = ApprovalRequestId.makeUnsafe("req-choice-timer");
    const createdAt = "2026-10-06T19:53:00.000Z";
    const thread = makeThread({
      id: THREAD_ID,
      session: {
        provider: "codex",
        status: "running",
        orchestrationStatus: "running",
        activeTurnId: TURN_ID,
        createdAt,
        updatedAt: createdAt,
      },
      latestTurn: {
        turnId: TURN_ID,
        state: "running",
        requestedAt: createdAt,
        startedAt: createdAt,
        completedAt: null,
        assistantMessageId: null,
      },
      hasPendingUserInput: true,
      activities: [
        makeActivity({
          id: "req-choice-timer-activity",
          kind: "user-input.requested",
          tone: "info",
          createdAt,
          sequence: 1,
          turnId: TURN_ID,
          payload: {
            requestId,
            questions: [
              {
                id: "q",
                header: "Choice",
                question: "Which?",
                options: [
                  { label: "A", description: "A" },
                  { label: "B", description: "B" },
                ],
              },
            ],
          },
        }),
      ],
    });
    nativeApiMocks.dispatchCommand.mockResolvedValue(undefined);

    const { result } = await renderHook(() =>
      useChatPendingInteractions({
        threadId: THREAD_ID,
        activeThread: thread,
        runtimeMode: "approval-required",
        promptRef: { current: "" },
        setPrompt: () => undefined,
        setComposerCursor: () => undefined,
        setComposerTrigger: () => undefined,
        setComposerHighlightedItemId: () => undefined,
      }),
    );

    const choiceSnapshot = result.current.onToggleActivePendingUserInputOption("q", "A");
    result.current.onChangeActivePendingUserInputCustomAnswer("q", "B custom", 8, 8, false);
    result.current.onAdvanceActivePendingUserInput(
      choiceSnapshot ? { q: choiceSnapshot } : undefined,
    );

    await vi.waitFor(() => expect(nativeApiMocks.dispatchCommand).toHaveBeenCalledOnce());
    expect(nativeApiMocks.dispatchCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "thread.user-input.respond",
        answers: { q: "B custom" },
      }),
    );
  });

  it("returns false and refreshes thread when an async user input was already answered elsewhere (S1-68)", async () => {
    const messageId = MessageId.makeUnsafe("async-race-msg");
    const thread = makeThread({
      id: THREAD_ID,
      messages: [
        {
          id: messageId,
          role: "assistant",
          text: "Question",
          createdAt: "2026-03-13T12:00:00.000Z",
          streaming: false,
          asyncUserInput: {
            questions: [{ title: "Which?", options: ["A", "B"] }],
          },
        },
      ],
    });
    useStore.setState(makeState(thread));
    nativeApiMocks.dispatchCommand.mockRejectedValueOnce(
      new Error(ASYNC_USER_INPUT_ALREADY_ANSWERED),
    );
    nativeApiMocks.subscribeThread.mockResolvedValueOnce(undefined);

    const { result } = await renderHook(() => useAsyncUserInputResponse(THREAD_ID));
    const accepted = await result.current(messageId, ["A"]);

    expect(accepted).toBe(false);
    expect(nativeApiMocks.subscribeThread).toHaveBeenCalledOnce();
  });
});
