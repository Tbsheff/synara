import type { ModelSelection, ProjectId, ThreadId } from "@synara/contracts";

import {
  buildGroupConfigureInput,
  buildGroupSettingsBaseline,
} from "~/components/chat/group/groupSettingsDialog.logic";
import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { t } from "~/i18n";
import { createGroupProject } from "./groupProjects";
import { requireHostSession, type HostSession } from "./hostSession";
import { errorText } from "./hubActions";
import {
  libraryUploadItems,
  libraryUploadLimitMessage,
  splitOversizedLibraryItems,
  uploadLibraryFile,
  type LibraryUploadItem,
} from "./libraryUpload";
import { newCommandId, newProjectId } from "./utils";

export type HubContextItem = { readonly id: string; readonly label: string } & (
  | { readonly kind: "repository"; readonly projectId: ProjectId }
  | { readonly kind: "chat"; readonly threadId: ThreadId }
  | { readonly kind: "file"; readonly file: File }
);

export interface HubDraft {
  readonly title: string;
  readonly goal: string;
  readonly instructions: string;
  readonly modelSelection: ModelSelection;
  readonly coordinatorIcon: string;
  readonly coordinatorColor: string;
  readonly context: readonly HubContextItem[];
}

export interface CreatedHub {
  readonly projectId: ProjectId;
  readonly coordinatorThreadId: ThreadId | null;
}

export interface HubCreationResult {
  readonly hub: CreatedHub;
  readonly failures: ReadonlyMap<string, string>;
}

export const hubRepositoryItem = (projectId: ProjectId, label: string): HubContextItem => ({
  id: `repository:${projectId}`,
  kind: "repository",
  projectId,
  label,
});

export const hubChatItem = (threadId: ThreadId, label: string): HubContextItem => ({
  id: `chat:${threadId}`,
  kind: "chat",
  threadId,
  label,
});

const hubFileItem = ({ path, file }: LibraryUploadItem): HubContextItem => ({
  id: `file:${path}`,
  kind: "file",
  label: path,
  file,
});

export function mergeHubContext(
  current: readonly HubContextItem[],
  added: readonly HubContextItem[],
): HubContextItem[] {
  return [...new Map([...current, ...added].map((item) => [item.id, item])).values()];
}

export function addHubFiles(
  current: readonly HubContextItem[],
  files: Iterable<File>,
): { readonly context: readonly HubContextItem[]; readonly message: string | null } {
  const { accepted, oversizedMessage } = splitOversizedLibraryItems(libraryUploadItems(files));
  const context = mergeHubContext(current, accepted.map(hubFileItem));
  const limitMessage = libraryUploadLimitMessage(
    context.flatMap((item) =>
      item.kind === "file" ? [{ path: item.label, file: item.file }] : [],
    ),
  );
  return limitMessage === null
    ? { context, message: oversizedMessage }
    : { context: current, message: limitMessage };
}

export class HubCreation {
  #projectId: ProjectId | null = null;
  #projectTitle: string | null = null;
  #configureRequest: { readonly id: string; readonly fingerprint: string } | null = null;
  #hub: CreatedHub | null = null;
  #session: HostSession | null = null;
  readonly #added = new WeakSet<HubContextItem>();

  get containerExists() {
    return this.#projectTitle !== null;
  }

  get isOnCurrentHost() {
    return this.#session?.isCurrent() === true;
  }

  async run(draft: HubDraft): Promise<HubCreationResult> {
    const session = (this.#session ??= requireHostSession());
    if (!this.#hub) {
      const projectId = await this.#ensureContainer(session, draft.title);
      this.#hub = await this.#configure(session, projectId, draft);
    }
    const failures = await this.#addContext(session, this.#hub.projectId, draft.context);
    return { hub: this.#hub, failures };
  }

  async #ensureContainer(session: HostSession, title: string): Promise<ProjectId> {
    const projectId = (this.#projectId ??= newProjectId());
    if (this.#projectTitle === title) return projectId;
    if (this.#projectTitle !== null) {
      await session.call((api) =>
        api.orchestration.dispatchCommand({
          type: "project.meta.update",
          commandId: newCommandId(),
          projectId,
          title,
        }),
      );
      this.#projectTitle = title;
      return projectId;
    }
    const createdId = await session.call(() => createGroupProject({ title, projectId }));
    if (!createdId) throw new Error(t("workspace:theHubsWorkspaceIsNotReadyYetTryAgain"));
    if (createdId !== projectId) {
      this.#projectId = null;
      throw new Error(t("workspace:hubDuplicate"));
    }
    this.#projectTitle = title;
    return projectId;
  }

  async #configure(
    session: HostSession,
    projectId: ProjectId,
    draft: HubDraft,
  ): Promise<CreatedHub> {
    const { title, goal, instructions, modelSelection, coordinatorIcon, coordinatorColor } = draft;
    const fingerprint = JSON.stringify([
      title,
      goal,
      instructions,
      modelSelection,
      coordinatorIcon,
      coordinatorColor,
    ]);
    if (this.#configureRequest?.fingerprint !== fingerprint) {
      this.#configureRequest = { id: crypto.randomUUID(), fingerprint };
    }
    const requestId = this.#configureRequest.id;
    const baseline = buildGroupSettingsBaseline({
      config: null,
      projectName: title,
      defaultModelSelection: modelSelection,
    });
    const input = buildGroupConfigureInput({
      projectId,
      mode: "onboarding",
      requestId,
      baseline,
      draft: { ...baseline.draft, goal: goal.trim(), coordinatorIcon, coordinatorColor },
      expectedRevision: 0,
      importedInstructions: instructions.trim(),
    });
    const overview = await session.call((api) => api.projectAgent.configure(input));
    useProjectAgentSummariesStore.getState().applyOverview(overview);
    return { projectId, coordinatorThreadId: overview.config?.coordinatorThreadId ?? null };
  }

  async #addContext(
    session: HostSession,
    projectId: ProjectId,
    context: readonly HubContextItem[],
  ) {
    const failures = new Map<string, string>();
    for (const item of context) {
      if (this.#added.has(item)) continue;
      await addContextItem(session, projectId, item).then(
        () => this.#added.add(item),
        (error: unknown) => failures.set(item.id, errorText(error)),
      );
    }
    return failures;
  }
}

async function addContextItem(session: HostSession, projectId: ProjectId, item: HubContextItem) {
  if (item.kind === "file") {
    return session.call(() => uploadLibraryFile(projectId, item.label, item.file));
  }
  if (item.kind === "chat") return moveChatIntoHub(session, projectId, item.threadId);
  await linkRepositoryToHub(session, projectId, item.projectId);
}

async function moveChatIntoHub(session: HostSession, hubProjectId: ProjectId, chat: ThreadId) {
  const { workerThreadId } = await session.call((api) =>
    api.hubMove.moveThread({ hubProjectId, sourceThreadId: chat }),
  );
  useProjectAgentSummariesStore.getState().applyEvent({
    type: "thread-index-upserted",
    projectId: hubProjectId,
    threads: [
      {
        projectId: hubProjectId,
        threadId: workerThreadId,
        excluded: false,
        archived: false,
        summaryStatus: "pending",
        lastUpdatedAt: null,
        lastSummarizedAt: null,
      },
    ],
  });
}

export async function linkRepositoryToHub(
  session: HostSession,
  projectId: ProjectId,
  linkedProjectId: ProjectId,
) {
  const overview = await session.call((api) =>
    api.projectAgent.linkProject({ requestId: crypto.randomUUID(), projectId, linkedProjectId }),
  );
  useProjectAgentSummariesStore.getState().applyOverview(overview);
  return overview;
}
