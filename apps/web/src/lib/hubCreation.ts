import type { ModelSelection, ProjectId, ThreadId } from "@synara/contracts";

import {
  buildGroupConfigureInput,
  buildGroupSettingsBaseline,
} from "~/components/chat/group/groupSettingsDialog.logic";
import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { t } from "~/i18n";
import { readNativeApi } from "~/nativeApi";
import { createGroupProject } from "./groupProjects";
import { errorText } from "./hubActions";
import { uploadLibraryFile } from "./libraryUpload";
import { newCommandId, newProjectId } from "./utils";

export type HubContextItem = { readonly id: string; readonly label: string } & (
  | { readonly kind: "repository"; readonly projectId: ProjectId }
  | { readonly kind: "file"; readonly file: File }
);

export interface HubDraft {
  readonly title: string;
  readonly goal: string;
  readonly instructions: string;
  readonly modelSelection: ModelSelection;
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

const isSkippedPathSegment = (segment: string) =>
  segment.startsWith(".") || segment === "node_modules";

export function hubFileItems(files: Iterable<File>): HubContextItem[] {
  return Array.from(files, (file) => ({ file, path: file.webkitRelativePath || file.name }))
    .filter(({ path }) => !path.split("/").some(isSkippedPathSegment))
    .map(({ file, path }) => ({ id: `file:${path}`, kind: "file", label: path, file }));
}

export function mergeHubContext(
  current: readonly HubContextItem[],
  added: readonly HubContextItem[],
): HubContextItem[] {
  return [...new Map([...current, ...added].map((item) => [item.id, item])).values()];
}

export class HubCreation {
  #projectId: ProjectId | null = null;
  #projectTitle: string | null = null;
  #configureRequest: { readonly id: string; readonly fingerprint: string } | null = null;
  #hub: CreatedHub | null = null;
  readonly #added = new Set<string>();

  get containerExists() {
    return this.#projectTitle !== null;
  }

  async run(draft: HubDraft): Promise<HubCreationResult> {
    const api = readNativeApi();
    if (!api?.projectAgent) throw new Error(t("workspace:theHubsWorkspaceIsNotReadyYetTryAgain"));
    if (!this.#hub) {
      await this.#ensureContainer(draft.title);
      this.#hub = await this.#configure(draft);
    }
    return { hub: this.#hub, failures: await this.#addContext(this.#hub.projectId, draft.context) };
  }

  async #ensureContainer(title: string) {
    if (this.#projectTitle === title) return;
    if (this.#projectTitle !== null && this.#projectId) {
      await readNativeApi()?.orchestration.dispatchCommand({
        type: "project.meta.update",
        commandId: newCommandId(),
        projectId: this.#projectId,
        title,
      });
      this.#projectTitle = title;
      return;
    }
    const projectId = this.#projectId ?? newProjectId();
    this.#projectId = projectId;
    const createdId = await createGroupProject({ title, projectId });
    if (!createdId) throw new Error(t("workspace:theHubsWorkspaceIsNotReadyYetTryAgain"));
    if (createdId !== projectId) {
      this.#projectId = null;
      throw new Error(t("workspace:hubDuplicate"));
    }
    this.#projectTitle = title;
  }

  async #configure(draft: HubDraft): Promise<CreatedHub> {
    const api = readNativeApi()?.projectAgent;
    const projectId = this.#projectId;
    if (!api || !projectId) throw new Error(t("workspace:theHubsWorkspaceIsNotReadyYetTryAgain"));
    const { title, goal, instructions, modelSelection } = draft;
    const fingerprint = JSON.stringify([title, goal, instructions, modelSelection]);
    if (this.#configureRequest?.fingerprint !== fingerprint) {
      this.#configureRequest = { id: crypto.randomUUID(), fingerprint };
    }
    const baseline = buildGroupSettingsBaseline({
      config: null,
      projectName: title,
      defaultModelSelection: modelSelection,
    });
    const overview = await api.configure(
      buildGroupConfigureInput({
        projectId,
        mode: "onboarding",
        requestId: this.#configureRequest.id,
        baseline,
        draft: { ...baseline.draft, goal: goal.trim() },
        expectedRevision: 0,
        importedInstructions: instructions.trim(),
      }),
    );
    useProjectAgentSummariesStore.getState().applyOverview(overview);
    return { projectId, coordinatorThreadId: overview.config?.coordinatorThreadId ?? null };
  }

  async #addContext(projectId: ProjectId, context: readonly HubContextItem[]) {
    const failures = new Map<string, string>();
    for (const item of context) {
      if (this.#added.has(item.id)) continue;
      await addContextItem(projectId, item).then(
        () => this.#added.add(item.id),
        (error: unknown) => failures.set(item.id, errorText(error)),
      );
    }
    return failures;
  }
}

async function addContextItem(projectId: ProjectId, item: HubContextItem) {
  if (item.kind === "file") return uploadLibraryFile(projectId, item.label, item.file);
  await linkRepositoryToHub(projectId, item.projectId);
}

export async function linkRepositoryToHub(projectId: ProjectId, linkedProjectId: ProjectId) {
  const api = readNativeApi()?.projectAgent;
  if (!api) throw new Error(t("workspace:theHubsWorkspaceIsNotReadyYetTryAgain"));
  const overview = await api.linkProject({
    requestId: crypto.randomUUID(),
    projectId,
    linkedProjectId,
  });
  useProjectAgentSummariesStore.getState().applyOverview(overview);
  return overview;
}
