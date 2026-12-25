import type { ContextMenuItem, ProjectId, ThreadId } from "@synara/contracts";
import { threadHasInFlightTurn } from "@synara/shared/groupThreadState";

import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { toastManager } from "~/components/ui/toast";
import { t } from "~/i18n";
import type { SidebarThreadSummary } from "~/types";
import { contextMenuGroup } from "./contextMenuGroup";
import { THREAD_CONTEXT_MENU_ICONS } from "./contextMenuIcons";
import { postGroupPickup } from "./groupProjects";
import { readHostSession, type HostSession } from "./hostSession";
import { errorText, showRetryableError, syncShellSnapshot } from "./hubActions";
import { linkRepositoryToHub } from "./hubCreation";

interface NamedProject {
  readonly id: ProjectId;
  readonly name: string;
}

export interface MovableChat {
  readonly id: ThreadId;
  readonly title: string;
  readonly repository: NamedProject | null;
}

export type ChatMoveAction =
  | { readonly kind: "new-hub" }
  | { readonly kind: "continue" | "move"; readonly hubProjectId: ProjectId };

const NEW_HUB_ID = "chat-hub:new-hub";
const CONTINUE_PREFIX = "chat-hub:continue:";
const MOVE_PREFIX = "chat-hub:move:";

export function buildChatMoveMenu(input: {
  readonly hubs: readonly NamedProject[];
  readonly inRepository: boolean;
}): ContextMenuItem<string>[] {
  const icon = THREAD_CONTEXT_MENU_ICONS.group;
  return contextMenuGroup<string>(
    { id: "chat-hub", label: t("workspace:chatMove"), icon, separatorBefore: true },
    [
      { id: NEW_HUB_ID, label: t("workspace:chatContinueAsNewHub"), icon },
      ...input.hubs.map((hub, index) => ({
        id: `${CONTINUE_PREFIX}${hub.id}`,
        label: t("workspace:continueInHubNamed", { name: hub.name }),
        icon,
        separatorBefore: index === 0,
      })),
      ...(input.inRepository ? input.hubs : []).map((hub, index) => ({
        id: `${MOVE_PREFIX}${hub.id}`,
        label: t("workspace:chatMoveToHub", { hub: hub.name }),
        icon,
        separatorBefore: index === 0,
      })),
    ],
  );
}

export function parseChatMoveAction(id: string | null): ChatMoveAction | null {
  if (id === NEW_HUB_ID) return { kind: "new-hub" };
  for (const [prefix, kind] of [
    [CONTINUE_PREFIX, "continue"],
    [MOVE_PREFIX, "move"],
  ] as const) {
    if (id?.startsWith(prefix)) return { kind, hubProjectId: id.slice(prefix.length) as ProjectId };
  }
  return null;
}

export function refuseRunningChat(
  thread: Pick<
    SidebarThreadSummary,
    "session" | "latestTurn" | "hasLiveTailWork" | "hasPendingApprovals" | "hasPendingUserInput"
  >,
): boolean {
  const running =
    threadHasInFlightTurn(thread) ||
    thread.hasLiveTailWork ||
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput;
  if (running) {
    toastManager.add({
      type: "error",
      title: t("workspace:chatStillRunning"),
      description: t("workspace:chatStillRunningHint"),
    });
  }
  return running;
}

export function sendChatToCoordinator(
  coordinatorThreadId: ThreadId,
  chat: Pick<MovableChat, "id" | "title">,
): Promise<boolean> {
  return postGroupPickup(
    coordinatorThreadId,
    `A thread was handed to this hub for you to pick up: "${chat.title}" (thread id ${chat.id}). Use synara_read_thread to read it and continue the work it was doing.`,
    t("workspace:hubVerifyPickup"),
    (error, retry) => {
      showRetryableError({
        title: t("workspace:couldNotNotifyTheCoordinator"),
        description: errorText(error),
        retryLabel: t("workspace:hubCheckRetry"),
        retry,
      });
    },
  );
}

async function linkChatRepository(session: HostSession, chat: MovableChat, hub: NamedProject) {
  const overview = await session.call((api) => api.projectAgent.getOverview({ projectId: hub.id }));
  if (!chat.repository || overview.linkedProjectIds.includes(chat.repository.id)) return overview;
  return linkRepositoryToHub(session, hub.id, chat.repository.id);
}

const askOnHost = (session: HostSession, question: string) =>
  session.call((api) => api.dialogs.confirm(question)).catch(() => false);

export async function continueChatInHub(
  chat: MovableChat,
  hub: NamedProject,
  onOpenThread: (threadId: ThreadId) => void,
): Promise<void> {
  const session = readHostSession();
  if (!session) return;
  const question = chat.repository
    ? t("workspace:confirmChatContinueWithRepository", {
        hub: hub.name,
        repo: chat.repository.name,
      })
    : t("workspace:confirmChatContinue", { hub: hub.name });
  const send = async () => {
    const overview = await linkChatRepository(session, chat, hub);
    const coordinatorThreadId = overview.config?.coordinatorThreadId;
    if (!coordinatorThreadId) throw new Error(t("workspace:setUpTheHubSCoordinatorToHandThe"));
    const sent = await sendChatToCoordinator(coordinatorThreadId, chat);
    if (sent && session.isCurrent()) onOpenThread(coordinatorThreadId);
  };
  const attempt = (): Promise<void> =>
    send().catch((error: unknown) => {
      showRetryableError({
        title: t("workspace:chatContinueFailed"),
        description: errorText(error),
        retry: attempt,
      });
    });
  if (await askOnHost(session, question)) await attempt();
}

export async function moveChatToHub(
  chat: MovableChat,
  hub: NamedProject,
  onOpenThread: (threadId: ThreadId) => void,
): Promise<void> {
  const session = readHostSession();
  if (!session) return;
  const question = t("workspace:confirmChatMove", {
    hub: hub.name,
    repo: chat.repository?.name ?? "",
  });
  const move = async () => {
    const moved = await session.call((api) =>
      api.hubMove.moveThread({ hubProjectId: hub.id, sourceThreadId: chat.id }),
    );
    useProjectAgentSummariesStore.getState().applyEvent({
      type: "thread-index-upserted",
      projectId: hub.id,
      threads: [
        {
          projectId: hub.id,
          threadId: moved.workerThreadId,
          excluded: false,
          archived: false,
          summaryStatus: "pending",
          lastUpdatedAt: null,
          lastSummarizedAt: null,
        },
      ],
    });
    toastManager.add({
      type: "success",
      title: t("workspace:chatMovedToHub", { hub: hub.name }),
      description: t("workspace:chatMovedToHubHint"),
    });
    await syncShellSnapshot(session).catch(() => undefined);
    if (session.isCurrent()) onOpenThread(moved.workerThreadId);
  };
  const attempt = (): Promise<void> =>
    move().catch((error: unknown) => {
      showRetryableError({
        title: t("workspace:chatMoveFailed"),
        description: t("workspace:chatMoveFailedHint", { reason: errorText(error) }),
        retry: attempt,
      });
    });
  if (await askOnHost(session, question)) await attempt();
}
