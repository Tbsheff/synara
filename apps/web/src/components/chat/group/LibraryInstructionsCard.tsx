import type { ProjectId } from "@synara/contracts";
import { lazy, useEffect, useState } from "react";

import { useProjectInstructionsSource } from "~/components/chat/project/useProjectInstructionsSource";
import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { MountOnFirstOpen } from "~/components/MountOnFirstOpen";
import { useTranslation } from "~/i18n";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";

const INSTRUCTIONS_PATH = "instructions.md";
const TEMPLATE_HEADING = /^\s*# Instructions[ \t]*(?=\r?\n|$)/;

const GroupSettingsDialog = lazy(() =>
  import("./GroupSettingsDialog").then((module) => ({ default: module.GroupSettingsDialog })),
);

function useInstructionsFollowingSaves(projectId: ProjectId): string {
  const { instructions } = useProjectInstructionsSource(projectId);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    const api = readNativeApi()?.projectAgent;
    if (!api) return;
    let revision = 0;
    let current = true;
    const unsubscribe = api.onEvent((event) => {
      if (event.type !== "document-head-updated") return;
      if (event.head.projectId !== projectId || event.head.logicalPath !== INSTRUCTIONS_PATH)
        return;
      revision += 1;
      const request = revision;
      void api.readDocument({ projectId, logicalPath: INSTRUCTIONS_PATH }).then(
        (read) => {
          if (current && request === revision) setSaved(read.document.content);
        },
        () => undefined,
      );
    });
    void api.subscribe({ projectId }).catch(() => undefined);
    return () => {
      current = false;
      unsubscribe();
      void api.unsubscribe({ projectId }).catch(() => undefined);
    };
  }, [projectId]);
  return saved ?? instructions;
}

export function LibraryInstructionsCard({
  projectId,
  onOpenSettings,
}: {
  projectId: ProjectId;
  onOpenSettings?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const instructions = useInstructionsFollowingSaves(projectId)
    .replace(TEMPLATE_HEADING, "")
    .trim();
  const project = useStore((state) => state.projects.find((entry) => entry.id === projectId));
  const configured = useProjectAgentSummariesStore(
    (state) => state.summariesByProjectId.get(projectId)?.configured !== false,
  );
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-interactive="true"
        aria-label={t("workspace:libraryEditInstructions")}
        className="hub-focus group/instructions relative block h-[92px] w-full shrink-0 cursor-pointer overflow-hidden rounded-[10px] bg-hub-field text-left outline-hidden transition-colors duration-150 hover:bg-hub-ghost motion-reduce:transition-none"
        onClick={() => (onOpenSettings ? onOpenSettings() : setOpen(true))}
      >
        <span className="absolute inset-x-5 top-5 flex h-[76px] flex-col gap-1 overflow-hidden rounded-t-[6px] bg-hub-popup px-4 pt-3.5 shadow-[0_0_0_1px_rgb(0_0_0/0.08),0_2px_4px_rgb(11_11_11/0.07),0_6px_16px_rgb(11_11_11/0.08)] transition-transform duration-150 ease-out group-hover/instructions:-translate-y-1 group-focus-visible/instructions:-translate-y-1 motion-reduce:transition-none">
          <span className="text-hub-md font-hub-heading text-hub-ink">
            {t("workspace:libraryInstructions")}
          </span>
          <span
            data-testid="library-instructions-preview"
            className="line-clamp-2 [mask-image:linear-gradient(to_top,transparent,black_12px)] pb-3.5 text-hub whitespace-pre-line text-hub-ink-2 wrap-anywhere"
          >
            {instructions || t("workspace:libraryTellCoordinator")}
          </span>
        </span>
      </button>
      {project && !onOpenSettings ? (
        <MountOnFirstOpen open={open}>
          <GroupSettingsDialog
            key={projectId}
            open={open}
            mode={configured ? "edit" : "onboarding"}
            projectId={projectId}
            projectName={project.name}
            workspacePath={project.cwd}
            defaultModelSelection={project.defaultModelSelection}
            initialSection="general"
            onOpenChange={setOpen}
          />
        </MountOnFirstOpen>
      ) : null}
    </>
  );
}
