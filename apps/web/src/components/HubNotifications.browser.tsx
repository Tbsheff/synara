import {
  ApprovalRequestId,
  MessageId,
  DEFAULT_HUB_SETTINGS,
  DEFAULT_SERVER_SETTINGS,
  EventId,
  ProjectId,
  ThreadId,
  TurnId,
  type HubNotificationSettings,
  type OrchestrationReadModel,
  type ProjectAgentSummary,
} from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { render } from "vitest-browser-react";

const route = vi.hoisted(() => ({ threadId: "another-thread" }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useParams: () => ThreadId.makeUnsafe(route.threadId),
  useRouter: () => ({ state: { location: { pathname: "/", search: {} } } }),
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) =>
    select({ location: { pathname: "/", search: {} } }),
}));
vi.mock("../hooks/useDiffRouteSearch", () => ({ useDiffRouteSearch: () => ({}) }));
vi.mock("../appSettings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../appSettings")>()),
  useAppSettings: () => ({
    settings: {
      enableTaskCompletionToasts: true,
      enableSystemTaskCompletionNotifications: false,
    },
  }),
}));

import { makeMate } from "../mates/matesTestFixtures";
import { useMatesStore } from "../mates/matesStore";
import { serverQueryKeys } from "../lib/serverReactQuery";
import { TaskCompletionNotifications } from "../notifications/taskCompletion";
import { useStore } from "../store";
import { initialState } from "../storeState";
import { makeActivity, makeReadModel, makeReadModelThread } from "../storeTestFixtures";
import { useProjectAgentSummariesStore } from "./chat/project/useProjectAgentSummaries";
import { toastManager } from "./ui/toast";

const HUB_ID = ProjectId.makeUnsafe("hub-1");
const REPOSITORY_ID = ProjectId.makeUnsafe("project-1");
const COORDINATOR_ID = ThreadId.makeUnsafe("coordinator-1");
const WORKER_ID = ThreadId.makeUnsafe("worker-1");
const PLAIN_THREAD_ID = ThreadId.makeUnsafe("plain-thread");

type ReadModelThread = OrchestrationReadModel["threads"][number];
type TurnState = NonNullable<ReadModelThread["latestTurn"]>["state"];

let addToast: MockInstance<typeof toastManager.add>;
let snapshotSequence = 0;
let threads: ReadonlyArray<ReadModelThread>;

function threadInTurn(id: ThreadId, projectId: ProjectId, state: TurnState): ReadModelThread {
  const now = new Date(Date.now() + 1_000).toISOString();
  const status = state === "completed" ? "ready" : state;
  return makeReadModelThread({
    id,
    projectId,
    title: id,
    latestTurn: {
      turnId: TurnId.makeUnsafe(`turn-of-${id}`),
      state,
      requestedAt: now,
      startedAt: now,
      completedAt: state === "running" ? null : now,
      assistantMessageId: null,
    },
    session: {
      threadId: id,
      status,
      providerName: "codex",
      runtimeMode: "full-access",
      activeTurnId: null,
      lastError: state === "error" ? "The model is unavailable." : null,
      updatedAt: now,
    },
  });
}

function show(next: ReadonlyArray<ReadModelThread>) {
  threads = next;
  const model = makeReadModel(threads[0]!);
  flushSync(() =>
    useStore.getState().syncServerReadModel({
      ...model,
      projects: [
        ...model.projects,
        { ...model.projects[0]!, id: HUB_ID, title: "Hub", workspaceRoot: "/tmp/hub" },
      ],
      threads: [...threads],
      snapshotSequence: ++snapshotSequence,
    }),
  );
}

const settle = (id: ThreadId, state: TurnState) =>
  show(
    threads.map((thread) =>
      thread.id === id ? threadInTurn(id, thread.projectId, state) : thread,
    ),
  );

function askForApproval(id: ThreadId) {
  const createdAt = new Date(Date.now() + 1_000).toISOString();
  show(
    threads.map((thread) =>
      thread.id === id
        ? {
            ...thread,
            hasPendingApprovals: true,
            pendingInteractions: [
              {
                interactionKind: "approval",
                requestId: ApprovalRequestId.makeUnsafe("request-1"),
                threadId: id,
                turnId: thread.latestTurn!.turnId,
                lifecycleGeneration: null,
                status: "pending",
                decision: null,
                responseCommandId: null,
                responseRequestedAt: null,
                createdAt,
                resolvedAt: null,
              },
            ],
            activities: [
              makeActivity({
                id: "approval",
                kind: "approval.requested",
                turnId: thread.latestTurn!.turnId,
                createdAt,
                payload: { requestId: "request-1", requestKind: "command" },
              }),
            ],
          }
        : thread,
    ),
  );
}

async function start(notifications: Partial<HubNotificationSettings> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  queryClient.setQueryData(serverQueryKeys.settings(), {
    ...DEFAULT_SERVER_SETTINGS,
    hubs: {
      [HUB_ID]: {
        ...DEFAULT_HUB_SETTINGS,
        notifications: { ...DEFAULT_HUB_SETTINGS.notifications, ...notifications },
      },
    },
  });
  await render(
    <QueryClientProvider client={queryClient}>
      <TaskCompletionNotifications />
    </QueryClientProvider>,
  );
}

const toastTitles = () => addToast.mock.calls.map(([options]) => options.title);

beforeEach(() => {
  route.threadId = "another-thread";
  useStore.setState(initialState);
  useProjectAgentSummariesStore.setState({
    summariesByProjectId: new Map([
      [
        HUB_ID,
        {
          projectId: HUB_ID,
          configured: true,
          coordinatorName: "Hub",
          coordinatorThreadId: COORDINATOR_ID,
          coordinatorStatus: "idle",
          revision: 1,
          memberThreadIds: [WORKER_ID],
          linkedProjectIds: [REPOSITORY_ID],
          coordinatorIcon: null,
          coordinatorColor: null,
        } satisfies ProjectAgentSummary,
      ],
    ]),
  });
  addToast = vi.spyOn(toastManager, "add").mockReturnValue("toast");
  show([
    threadInTurn(COORDINATOR_ID, HUB_ID, "running"),
    threadInTurn(WORKER_ID, REPOSITORY_ID, "running"),
    threadInTurn(PLAIN_THREAD_ID, REPOSITORY_ID, "running"),
  ]);
});

afterEach(() => {
  useMatesStore.setState(useMatesStore.getInitialState(), true);
  useStore.setState(useStore.getInitialState(), true);
  useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
  vi.restoreAllMocks();
});

describe("hub notifications", () => {
  it("announces coordinator posts and stays quiet about finished worker turns by default", async () => {
    await start();
    settle(WORKER_ID, "completed");
    settle(COORDINATOR_ID, "completed");
    await vi.waitFor(() => expect(toastTitles()).toEqual([COORDINATOR_ID]));
  });

  it("announces every finished turn when the hub asks for it", async () => {
    await start({ everyTurn: true });
    settle(WORKER_ID, "completed");
    await vi.waitFor(() => expect(toastTitles()).toEqual([WORKER_ID]));
  });

  it("announces a failed hub thread once, with the reason", async () => {
    await start();
    settle(WORKER_ID, "error");
    settle(WORKER_ID, "error");
    await vi.waitFor(() =>
      expect(addToast.mock.calls.map(([options]) => options)).toEqual([
        expect.objectContaining({ title: WORKER_ID, description: "The model is unavailable." }),
      ]),
    );
  });

  it("announces a waiting approval by default", async () => {
    await start();
    askForApproval(WORKER_ID);
    await vi.waitFor(() => expect(addToast).toHaveBeenCalledOnce());
  });

  it("stays silent for each kind that is turned off", async () => {
    await start({ coordinatorPosts: false, errors: false, needsInput: false });
    askForApproval(WORKER_ID);
    settle(WORKER_ID, "error");
    settle(COORDINATOR_ID, "completed");
    settle(PLAIN_THREAD_ID, "completed");
    await vi.waitFor(() => expect(toastTitles()).toEqual([PLAIN_THREAD_ID]));
  });

  it("announces a crash that ends a running turn", async () => {
    await start();
    const worker = threads[1];
    flushSync(() =>
      useStore.getState().applyOrchestrationEvents([
        {
          type: "thread.session-set",
          eventId: EventId.makeUnsafe("crash"),
          sequence: snapshotSequence + 1,
          aggregateKind: "thread",
          aggregateId: WORKER_ID,
          occurredAt: new Date(Date.now() + 2_000).toISOString(),
          commandId: null,
          causationEventId: null,
          correlationId: null,
          metadata: {},
          payload: {
            threadId: WORKER_ID,
            session: {
              ...worker!.session!,
              status: "error",
              activeTurnId: worker!.latestTurn!.turnId,
              lastError: "The provider stopped.",
              updatedAt: new Date(Date.now() + 2_000).toISOString(),
            },
          },
        },
      ]),
    );
    await vi.waitFor(() => expect(toastTitles()).toEqual([WORKER_ID]));
  });

  it("leaves a mate's posts alone while another thread of its project is in view", async () => {
    useMatesStore.setState({
      data: {
        ...useMatesStore.getState().data,
        mates: [{ ...makeMate(), name: "Robin", threadId: COORDINATOR_ID }],
      },
    });
    route.threadId = WORKER_ID;
    await start();
    const finished = threadInTurn(COORDINATOR_ID, HUB_ID, "completed");
    const now = finished.latestTurn!.completedAt!;
    const messageId = MessageId.makeUnsafe("reply");
    show([
      {
        ...finished,
        latestTurn: { ...finished.latestTurn!, assistantMessageId: messageId },
        messages: [
          {
            id: messageId,
            role: "assistant",
            text: "The plan is ready.",
            turnId: finished.latestTurn!.turnId,
            streaming: false,
            source: "native",
            createdAt: now,
            updatedAt: now,
          },
        ],
      },
      ...threads.slice(1),
    ]);
    await vi.waitFor(() => expect(addToast).toHaveBeenCalledOnce());
  });

  it("shows nothing from the hub while any of its threads is in view", async () => {
    route.threadId = COORDINATOR_ID;
    await start({ everyTurn: true });
    askForApproval(WORKER_ID);
    settle(WORKER_ID, "error");
    settle(PLAIN_THREAD_ID, "completed");
    await vi.waitFor(() => expect(toastTitles()).toEqual([PLAIN_THREAD_ID]));
  });
});
