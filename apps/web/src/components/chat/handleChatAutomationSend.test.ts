import { ProjectId, ThreadId, type ModelSelection } from "@synara/contracts";
import type { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  nativeApi: null as unknown,
  toastAdd: vi.fn(),
}));

const storeState = vi.hoisted(() => ({
  projects: [] as unknown[],
  threads: [] as unknown[],
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("../../test/reactHookHarness")).reactHookHarnessMock,
}));

vi.mock("~/nativeApi", () => ({
  readNativeApi: () => apiMocks.nativeApi,
}));

vi.mock("../ui/toast", () => ({
  toastManager: { add: apiMocks.toastAdd },
}));

vi.mock("../../routes/-automations.shared", async () => {
  const automationForm = await import("../../lib/automationForm");
  return {
    automationQueryKey: ["automations"] as const,
    createInputFromForm: automationForm.createInputFromForm,
    formatCadence: automationForm.formatCadence,
    isFormSubmittable: automationForm.isFormSubmittable,
    projectModelSelection: automationForm.projectModelSelection,
    scheduleFromForm: automationForm.scheduleFromForm,
    useAutomations: () => ({
      data: { definitions: [], runs: [] },
      updateMutation: { mutate: vi.fn() },
    }),
  };
});

vi.mock("../../storeSelectors", () => ({
  createAllThreadsSelector: () => (state: typeof storeState) => state.threads,
}));

vi.mock("../../store", () => ({
  useStore: (selector: (state: typeof storeState) => unknown) => selector(storeState),
}));

import { useComposerDraftStore } from "~/composerDraftStore";
import { reactHookHarness as reactHarness } from "../../test/reactHookHarness";
import type { Project, Thread } from "../../types";
import { handleChatAutomationSend } from "./handleChatAutomationSend";
import { useChatAutomationCreation } from "./useChatAutomationCreation";
import { useChatAutomationSetup } from "./useChatAutomationSetup";

const THREAD_A = ThreadId.makeUnsafe("thread-auto-a");
const THREAD_B = ThreadId.makeUnsafe("thread-auto-b");
const PROJECT_ID = ProjectId.makeUnsafe("project-auto-1");
const MODEL_SELECTION: ModelSelection = { provider: "codex", model: "gpt-5" };

const ACTIVE_PROJECT = {
  id: PROJECT_ID,
  name: "Demo",
  cwd: "/demo",
} as Project;

const ACTIVE_THREAD = {
  id: THREAD_A,
  projectId: PROJECT_ID,
  title: "Demo thread",
} as Thread;

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("handleChatAutomationSend + useChatAutomationCreation draft recovery", () => {
  const promptRef = { current: "" };
  const queryClient = {
    invalidateQueries: vi.fn(),
  } as unknown as QueryClient;

  const setComposerDraftPrompt = (targetThreadId: ThreadId, prompt: string) => {
    useComposerDraftStore.getState().setPrompt(targetThreadId, prompt);
  };

  const clearComposerInput = (targetThreadId: ThreadId) => {
    promptRef.current = "";
    useComposerDraftStore.getState().clearComposerContent(targetThreadId);
  };

  const editDraft = (targetThreadId: ThreadId, text: string) => {
    promptRef.current = text;
    setComposerDraftPrompt(targetThreadId, text);
  };

  const renderHooks = (threadId: ThreadId = THREAD_A) => {
    reactHarness.beginRender();
    const setup = useChatAutomationSetup({
      threadId,
      hasLiveTurn: false,
      promptRef,
      setComposerDraftPrompt,
    });
    const creation = useChatAutomationCreation({
      threadId,
      activeProject: ACTIVE_PROJECT,
      automationDraftSubmittingRef: setup.automationDraftSubmittingRef,
      isServerThread: true,
      activeThread: { ...ACTIVE_THREAD, id: threadId },
      providerOptionsForDispatch: undefined,
      setIsAutomationDraftSubmitting: setup.setIsAutomationDraftSubmitting,
      queryClient,
      promptRef,
      activeThreadIdRef: setup.activeThreadIdRef,
      clearComposerInput,
      resetAutomationDraftState: setup.resetAutomationDraftState,
      activeThreadAssociatedWorktree: {
        associatedWorktreePath: null,
        associatedWorktreeBranch: null,
        associatedWorktreeRef: null,
      },
      threadNotes: "",
      selectedModelSelection: MODEL_SELECTION,
      runtimeMode: "approval-required",
      interactionMode: "default",
      automationDraftForm: setup.automationDraftForm,
      automationDraftWarnings: setup.automationDraftWarnings,
      automationDraftWarningContext: setup.automationDraftWarningContext,
      acknowledgedAutomationWarnings: setup.acknowledgedAutomationWarnings,
    });
    return { setup, creation };
  };

  beforeEach(() => {
    reactHarness.reset();
    useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
    promptRef.current = "";
    apiMocks.nativeApi = null;
    apiMocks.toastAdd.mockReset();
    vi.mocked(queryClient.invalidateQueries).mockReset();
  });

  it("preserves a fresh draft typed while automation creation is in flight (S1-84)", async () => {
    const createStarted = createDeferred<void>();
    const createDeferredResult = createDeferred<{
      id: string;
      name: string;
      mode: "heartbeat";
      schedule: { type: "interval"; everySeconds: number };
    }>();
    const api = {
      server: { generateAutomationIntent: vi.fn(async () => null) },
      automation: {
        create: vi.fn(() => {
          createStarted.resolve();
          return createDeferredResult.promise;
        }),
      },
      orchestration: { dispatchCommand: vi.fn(async () => undefined) },
    };
    apiMocks.nativeApi = api;

    const { setup, creation } = renderHooks(THREAD_A);
    editDraft(THREAD_A, "/automation every 10 minutes check builds");

    const sendPromise = handleChatAutomationSend({
      threadId: THREAD_A,
      pendingAutomationConversation: setup.pendingAutomationConversation,
      trimmedPromptForSend: promptRef.current.trim(),
      threadWorkspaceCwd: "/demo",
      activeProject: ACTIVE_PROJECT,
      api: api as never,
      activeThreadIdRef: setup.activeThreadIdRef,
      pendingAutomationConversationRef: setup.pendingAutomationConversationRef,
      hasLiveTurn: false,
      hasLiveTurnRef: setup.hasLiveTurnRef,
      hasPromptOnlySendableContent: true,
      promptRef,
      setComposerDraftPrompt,
      activeThread: ACTIVE_THREAD,
      setComposerTrigger: vi.fn(),
      armTranscriptAutoFollow: vi.fn(),
      setPendingAutomationConversation: setup.setPendingAutomationConversation,
      automationProjects: [],
      selectedModelSelectionForSend: MODEL_SELECTION,
      setAutomationDraftWarningContext: setup.setAutomationDraftWarningContext,
      setAutomationDraftForm: setup.setAutomationDraftForm,
      setAutomationDraftWarnings: setup.setAutomationDraftWarnings,
      setAcknowledgedAutomationWarnings: setup.setAcknowledgedAutomationWarnings,
      setAutomationDraftOpen: setup.setAutomationDraftOpen,
      prepareAutomationFormForCreate: creation.prepareAutomationFormForCreate,
      createAutomationFromForm: creation.createAutomationFromForm,
      providerOptionsForDispatchForSend: undefined,
    });

    await createStarted.promise;
    editDraft(THREAD_A, "fresh draft");
    createDeferredResult.resolve({
      id: "auto-1",
      name: "Check builds",
      mode: "heartbeat",
      schedule: { type: "interval", everySeconds: 600 },
    });
    await sendPromise;

    expect(promptRef.current).toBe("fresh draft");
    expect(useComposerDraftStore.getState().draftsByThreadId[THREAD_A]?.prompt).toBe("fresh draft");
  });

  it("clears the composer when the submitted prompt was untouched during creation (S1-84 control)", async () => {
    const api = {
      server: { generateAutomationIntent: vi.fn(async () => null) },
      automation: {
        create: vi.fn(async () => ({
          id: "auto-2",
          name: "Check builds",
          mode: "heartbeat",
          schedule: { type: "interval", everySeconds: 600 },
        })),
      },
      orchestration: { dispatchCommand: vi.fn(async () => undefined) },
    };
    apiMocks.nativeApi = api;

    const { setup, creation } = renderHooks(THREAD_A);
    editDraft(THREAD_A, "/automation every 10 minutes check builds");

    await handleChatAutomationSend({
      threadId: THREAD_A,
      pendingAutomationConversation: setup.pendingAutomationConversation,
      trimmedPromptForSend: promptRef.current.trim(),
      threadWorkspaceCwd: "/demo",
      activeProject: ACTIVE_PROJECT,
      api: api as never,
      activeThreadIdRef: setup.activeThreadIdRef,
      pendingAutomationConversationRef: setup.pendingAutomationConversationRef,
      hasLiveTurn: false,
      hasLiveTurnRef: setup.hasLiveTurnRef,
      hasPromptOnlySendableContent: true,
      promptRef,
      setComposerDraftPrompt,
      activeThread: ACTIVE_THREAD,
      setComposerTrigger: vi.fn(),
      armTranscriptAutoFollow: vi.fn(),
      setPendingAutomationConversation: setup.setPendingAutomationConversation,
      automationProjects: [],
      selectedModelSelectionForSend: MODEL_SELECTION,
      setAutomationDraftWarningContext: setup.setAutomationDraftWarningContext,
      setAutomationDraftForm: setup.setAutomationDraftForm,
      setAutomationDraftWarnings: setup.setAutomationDraftWarnings,
      setAcknowledgedAutomationWarnings: setup.setAcknowledgedAutomationWarnings,
      setAutomationDraftOpen: setup.setAutomationDraftOpen,
      prepareAutomationFormForCreate: creation.prepareAutomationFormForCreate,
      createAutomationFromForm: creation.createAutomationFromForm,
      providerOptionsForDispatchForSend: undefined,
    });

    expect(promptRef.current).toBe("");
    expect(useComposerDraftStore.getState().draftsByThreadId[THREAD_A]?.prompt ?? "").toBe("");
  });

  it("does not clear another thread's active composer when switching threads mid-create (S1-84)", async () => {
    const createStarted = createDeferred<void>();
    const createDeferredResult = createDeferred<{
      id: string;
      name: string;
      mode: "heartbeat";
      schedule: { type: "interval"; everySeconds: number };
    }>();
    const api = {
      server: { generateAutomationIntent: vi.fn(async () => null) },
      automation: {
        create: vi.fn(() => {
          createStarted.resolve();
          return createDeferredResult.promise;
        }),
      },
      orchestration: { dispatchCommand: vi.fn(async () => undefined) },
    };
    apiMocks.nativeApi = api;

    const { setup, creation } = renderHooks(THREAD_A);
    editDraft(THREAD_A, "/automation every 10 minutes check builds");

    const sendPromise = handleChatAutomationSend({
      threadId: THREAD_A,
      pendingAutomationConversation: setup.pendingAutomationConversation,
      trimmedPromptForSend: promptRef.current.trim(),
      threadWorkspaceCwd: "/demo",
      activeProject: ACTIVE_PROJECT,
      api: api as never,
      activeThreadIdRef: setup.activeThreadIdRef,
      pendingAutomationConversationRef: setup.pendingAutomationConversationRef,
      hasLiveTurn: false,
      hasLiveTurnRef: setup.hasLiveTurnRef,
      hasPromptOnlySendableContent: true,
      promptRef,
      setComposerDraftPrompt,
      activeThread: ACTIVE_THREAD,
      setComposerTrigger: vi.fn(),
      armTranscriptAutoFollow: vi.fn(),
      setPendingAutomationConversation: setup.setPendingAutomationConversation,
      automationProjects: [],
      selectedModelSelectionForSend: MODEL_SELECTION,
      setAutomationDraftWarningContext: setup.setAutomationDraftWarningContext,
      setAutomationDraftForm: setup.setAutomationDraftForm,
      setAutomationDraftWarnings: setup.setAutomationDraftWarnings,
      setAcknowledgedAutomationWarnings: setup.setAcknowledgedAutomationWarnings,
      setAutomationDraftOpen: setup.setAutomationDraftOpen,
      prepareAutomationFormForCreate: creation.prepareAutomationFormForCreate,
      createAutomationFromForm: creation.createAutomationFromForm,
      providerOptionsForDispatchForSend: undefined,
    });

    await createStarted.promise;
    renderHooks(THREAD_B);
    editDraft(THREAD_B, "draft on thread B");

    createDeferredResult.resolve({
      id: "auto-3",
      name: "Check builds",
      mode: "heartbeat",
      schedule: { type: "interval", everySeconds: 600 },
    });
    await sendPromise;

    expect(promptRef.current).toBe("draft on thread B");
    expect(useComposerDraftStore.getState().draftsByThreadId[THREAD_B]?.prompt).toBe(
      "draft on thread B",
    );
    expect(useComposerDraftStore.getState().draftsByThreadId[THREAD_A]?.prompt ?? "").toBe("");
  });

  it("preserves literal wildcards when cancelling automation clarification (S1-85)", async () => {
    const api = {
      server: { generateAutomationIntent: vi.fn(async () => null) },
      automation: { create: vi.fn() },
      orchestration: { dispatchCommand: vi.fn() },
    };
    apiMocks.nativeApi = api;

    let rendered = renderHooks(THREAD_A);
    editDraft(THREAD_A, "/automation check files matching *.ts?");

    await handleChatAutomationSend({
      threadId: THREAD_A,
      pendingAutomationConversation: rendered.setup.pendingAutomationConversation,
      trimmedPromptForSend: promptRef.current.trim(),
      threadWorkspaceCwd: "/demo",
      activeProject: ACTIVE_PROJECT,
      api: api as never,
      activeThreadIdRef: rendered.setup.activeThreadIdRef,
      pendingAutomationConversationRef: rendered.setup.pendingAutomationConversationRef,
      hasLiveTurn: false,
      hasLiveTurnRef: rendered.setup.hasLiveTurnRef,
      hasPromptOnlySendableContent: true,
      promptRef,
      setComposerDraftPrompt,
      activeThread: ACTIVE_THREAD,
      setComposerTrigger: vi.fn(),
      armTranscriptAutoFollow: vi.fn(),
      setPendingAutomationConversation: rendered.setup.setPendingAutomationConversation,
      automationProjects: [],
      selectedModelSelectionForSend: MODEL_SELECTION,
      setAutomationDraftWarningContext: rendered.setup.setAutomationDraftWarningContext,
      setAutomationDraftForm: rendered.setup.setAutomationDraftForm,
      setAutomationDraftWarnings: rendered.setup.setAutomationDraftWarnings,
      setAcknowledgedAutomationWarnings: rendered.setup.setAcknowledgedAutomationWarnings,
      setAutomationDraftOpen: rendered.setup.setAutomationDraftOpen,
      prepareAutomationFormForCreate: rendered.creation.prepareAutomationFormForCreate,
      createAutomationFromForm: rendered.creation.createAutomationFromForm,
      providerOptionsForDispatchForSend: undefined,
    });

    rendered = renderHooks(THREAD_A);
    rendered.setup.cancelAutomationConversation();

    expect(promptRef.current).toBe("/automation check files matching *.ts?");
    expect(useComposerDraftStore.getState().draftsByThreadId[THREAD_A]?.prompt).toBe(
      "/automation check files matching *.ts?",
    );
  });
});
