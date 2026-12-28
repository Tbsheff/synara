import type { ProjectId } from "@synara/contracts";
import { useMemo, useState, type ReactNode } from "react";

import type { Project } from "~/types";
import type { useProjectAgent } from "~/components/chat/project/useProjectAgent";
import { HUB_FIELD_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "~/components/hub/hubStyles";
import { abbreviateHomePath } from "~/components/sidebarHoverCardAnchors";
import { SelectItem } from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { getRevealInFolderLabel } from "~/lib/fileReferenceContextMenu";
import { AddPlusIcon, FolderOpenIcon, GitBranchIcon, XIcon } from "~/lib/icons";
import { revealFolderInShell } from "~/lib/revealFolder";
import { cn, getNavigatorPlatform } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import { useWorkspacePathsStore } from "~/workspacePathsStore";

import { GroupLinkProjectPopover } from "./GroupLinkProjectDialog";
import { HubSelect, HubSettingsHeading } from "./HubSettingsRow";
import { GroupTextFieldFrame, type HubTextFieldControl } from "./GroupTextFieldFrame";
import type { GroupSettingsDraft } from "./groupSettingsDialog.logic";

const CARD_CLASS = "rounded-[12px] border border-hub-line px-4 py-2";
const NOTE_CLASS = "text-hub-sm leading-[17px] text-hub-ink-2";
const ICON_BUTTON_CLASS =
  "hub-focus flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-hub-ink outline-none hover:bg-hub-ghost";

function CardRow(props: {
  readonly label: ReactNode;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly below?: ReactNode;
}) {
  return (
    <div className="border-b border-hub-line py-2 last:border-b-0">
      <div className="flex min-h-8 items-center gap-7">
        <div className="min-w-0 flex-1">
          <div className="text-hub text-hub-ink">{props.label}</div>
          {props.description ? (
            <div className={cn(NOTE_CLASS, "break-all")}>{props.description}</div>
          ) : null}
        </div>
        {props.children ? <div className="shrink-0">{props.children}</div> : null}
      </div>
      {props.below}
    </div>
  );
}

export function GroupEnvironmentSection(props: {
  readonly workspacePath: string;
  readonly draft: GroupSettingsDraft;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly libraryPath: HubTextFieldControl;
  readonly libraryRemoteUrl: HubTextFieldControl;
  readonly onChange: (patch: Partial<GroupSettingsDraft>) => void;
  readonly onSettingSaved?: (() => void) | undefined;
}) {
  const { t } = useTranslation();

  const { draft, libraryPath, libraryRemoteUrl, onChange } = props;
  const projects = useStore((state) => state.projects);
  const homeDir = useWorkspacePathsStore((state) => state.homeDir);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);

  const projectById = useMemo(
    () => new Map(projects.map((project) => [project.id, project] as const)),
    [projects],
  );
  const linkedProjectIds = props.agent.overview?.linkedProjectIds ?? [];
  const linkedProjects = linkedProjectIds
    .map((id) => projectById.get(id))
    .filter((project): project is Project => project !== undefined);
  const missingLinkedIds = linkedProjectIds.filter((id) => !projectById.has(id));

  const revealLabel = getRevealInFolderLabel(getNavigatorPlatform());
  const canReveal =
    typeof window !== "undefined" && Boolean(window.desktopBridge) && props.workspacePath;
  const canPickFolder = typeof window !== "undefined" && Boolean(window.desktopBridge?.pickFolder);
  const workerEnvironmentLabel = (value: GroupSettingsDraft["workerEnvironment"]) =>
    value === "local" ? t("computer:worktreeMode_local") : t("common:worktreeMode_worktree");

  const linkProject = async (projectId: ProjectId) => {
    const ok = await props.agent.linkProject(projectId);
    if (!ok) {
      toastManager.add({
        type: "error",
        title: t("workspace:unableToLinkRepository"),
        description: props.agent.readError() ?? t("workspace:anUnknownErrorOccurred"),
      });
      return;
    }
    props.onSettingSaved?.();
  };

  const unlinkProject = async (linkedProjectId: ProjectId) => {
    const ok = await props.agent.unlinkProject(linkedProjectId);
    if (!ok) {
      toastManager.add({
        type: "error",
        title: t("workspace:unableToUnlinkRepository"),
        description: props.agent.readError() ?? t("workspace:anUnknownErrorOccurred"),
      });
      return;
    }
    props.onSettingSaved?.();
  };

  const pickLibraryPath = async () => {
    const api = readNativeApi();
    if (!api) return;
    const path = await api.dialogs.pickFolder().catch(() => null);
    if (path) onChange({ libraryPath: path });
  };

  const repositoryRow = (id: ProjectId, name: string, detail: string | undefined) => (
    <li key={id} className="flex min-h-10 items-center gap-3" title={detail}>
      <GitBranchIcon className="size-4 shrink-0 text-hub-ink-2" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-hub text-hub-ink">{name}</span>
      {detail === undefined ? (
        <span className={NOTE_CLASS}>{t("workspace:thisProjectIsNoLongerAvailable")}</span>
      ) : null}
      <button
        type="button"
        className={ICON_BUTTON_CLASS}
        aria-label={t("workspace:hubRemoveNamed", { name })}
        onClick={() => void unlinkProject(id)}
      >
        <XIcon className="size-5" aria-hidden />
      </button>
    </li>
  );

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <HubSettingsHeading className="min-h-8 pt-0">
          {t("workspace:editor_workspaceLabel")}
        </HubSettingsHeading>
        <div className={CARD_CLASS}>
          <div
            id="setting-worker-environment"
            className="mb-3 border-b border-hub-line pt-1.5 pb-3"
          >
            <div className="flex min-h-8 items-center gap-7">
              <span className="min-w-0 flex-1 text-hub text-hub-ink">
                {t("workspace:workerEnvironment")}
              </span>
              <HubSelect
                className="w-auto"
                ariaLabel={t("workspace:workerEnvironment")}
                value={draft.workerEnvironment}
                onValueChange={(value) =>
                  onChange({
                    workerEnvironment: value as GroupSettingsDraft["workerEnvironment"],
                  })
                }
                valueContent={workerEnvironmentLabel(draft.workerEnvironment)}
              >
                <SelectItem value="local">{workerEnvironmentLabel("local")}</SelectItem>
                <SelectItem value="worktree">{workerEnvironmentLabel("worktree")}</SelectItem>
              </HubSelect>
            </div>
            <p className={NOTE_CLASS}>{t("workspace:whereWorkerThreadsRunTheirTasks")}</p>
          </div>
          <div className="flex min-h-8 items-center gap-7">
            <h4 className={cn(NOTE_CLASS, "min-w-0 flex-1 font-normal")}>
              {t("workspace:linkedRepositories")}
            </h4>
            <GroupLinkProjectPopover
              open={linkPickerOpen}
              projects={projects}
              linkedProjectIds={linkedProjectIds}
              triggerClassName={cn(
                HUB_SECONDARY_BUTTON_CLASS,
                "gap-1 bg-transparent hover:bg-hub-ghost data-popup-open:bg-[var(--hub-pressed)]",
              )}
              triggerLabel={t("workspace:addRepository")}
              trigger={
                <>
                  <AddPlusIcon className="-ml-1 size-5 shrink-0" aria-hidden />
                  {t("workspace:hubAdd")}
                </>
              }
              onOpenChange={setLinkPickerOpen}
              onPick={(projectId) => {
                setLinkPickerOpen(false);
                void linkProject(projectId);
              }}
              onUnpick={(projectId) => {
                setLinkPickerOpen(false);
                void unlinkProject(projectId);
              }}
            />
          </div>
          {linkedProjectIds.length === 0 ? (
            <p className={cn(NOTE_CLASS, "py-2")}>{t("workspace:noLinkedRepositories")}</p>
          ) : (
            <ul>
              {linkedProjects.map((project) =>
                repositoryRow(project.id, project.name, abbreviateHomePath(project.cwd, homeDir)),
              )}
              {missingLinkedIds.map((id) => repositoryRow(id, id, undefined))}
            </ul>
          )}
        </div>
      </section>

      <section id="setting-hub-folder" className="flex flex-col gap-3">
        <HubSettingsHeading
          className="min-h-8 pt-0"
          action={
            canReveal ? (
              <button
                type="button"
                className={cn(HUB_SECONDARY_BUTTON_CLASS, "gap-1")}
                onClick={() => revealFolderInShell({ path: props.workspacePath })}
              >
                <FolderOpenIcon className="-ml-1 size-4 shrink-0" aria-hidden />
                {revealLabel}
              </button>
            ) : undefined
          }
        >
          {t("workspace:hubFolder")}
        </HubSettingsHeading>
        <div className={CARD_CLASS}>
          <p className={cn(NOTE_CLASS, "flex min-h-8 items-center break-all")}>
            {props.workspacePath
              ? abbreviateHomePath(props.workspacePath, homeDir)
              : t("workspace:noFolderAssigned")}
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <HubSettingsHeading className="min-h-8 pt-0">
          {t("workspace:libraryHosting")}
        </HubSettingsHeading>
        <div id="setting-location" className={CARD_CLASS}>
          <CardRow
            label={t("workspace:location")}
            description={
              canPickFolder
                ? draft.libraryPath
                  ? abbreviateHomePath(draft.libraryPath, homeDir)
                  : t("workspace:pathNotSet")
                : t("workspace:libraryAbsolutePath")
            }
            below={
              canPickFolder ? null : (
                <GroupTextFieldFrame control={libraryPath} className="mt-2">
                  <input
                    value={libraryPath.value}
                    onChange={(event) => libraryPath.onChange(event.target.value)}
                    placeholder={t("workspace:absolutePath")}
                    aria-label={t("workspace:libraryLocation")}
                    className={cn(HUB_FIELD_CLASS, "h-7 w-full px-2")}
                  />
                </GroupTextFieldFrame>
              )
            }
          >
            {canPickFolder ? (
              <button
                type="button"
                className={HUB_SECONDARY_BUTTON_CLASS}
                onClick={() => void pickLibraryPath()}
              >
                {t("workspace:change")}
              </button>
            ) : undefined}
          </CardRow>
          <div id="setting-git-remote">
            <CardRow
              label={t("workspace:gitRemote")}
              description={t("workspace:remoteTheLibraryPushesTo")}
              below={
                <GroupTextFieldFrame control={libraryRemoteUrl} className="mt-2">
                  <input
                    value={libraryRemoteUrl.value}
                    onChange={(event) => libraryRemoteUrl.onChange(event.target.value)}
                    placeholder="https://…"
                    aria-label={t("workspace:libraryGitRemote")}
                    className={cn(HUB_FIELD_CLASS, "h-7 w-full px-2")}
                  />
                </GroupTextFieldFrame>
              }
            />
          </div>
          <div id="setting-push-on-change" className="border-t border-hub-line">
            <CardRow
              label={t("workspace:pushOnChange")}
              description={t("workspace:pushLibraryCommitsToTheRemoteAutomatically")}
            >
              <Switch
                className="hub-switch"
                checked={draft.libraryPushOnChange}
                onCheckedChange={(checked) => onChange({ libraryPushOnChange: Boolean(checked) })}
                aria-label={t("workspace:pushOnChange")}
              />
            </CardRow>
          </div>
        </div>
        <p className={NOTE_CLASS}>{t("workspace:theLibraryIsAGitRepositoryEveryChangeIs")}</p>
      </section>
    </div>
  );
}
