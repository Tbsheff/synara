import type { ProjectId } from "@synara/contracts";
import { lazy, useEffect, useState } from "react";

import { useProjectInstructionsSource } from "~/components/chat/project/useProjectInstructionsSource";
import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { MountOnFirstOpen } from "~/components/MountOnFirstOpen";
import { useTranslation } from "~/i18n";
import { PencilIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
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

export function LibraryInstructionsCard({ projectId }: { projectId: ProjectId }) {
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
        data-tone={instructions ? undefined : "quiet"}
        aria-label={t("workspace:libraryEditInstructions")}
        className="hub-card group/instructions flex w-full shrink-0 cursor-pointer flex-col gap-1 rounded-xl px-3 py-2.5 text-left outline-hidden transition-[background-color,box-shadow,transform] duration-150 ease-out motion-reduce:transition-none motion-safe:active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen(true)}
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span className="text-ui-sm font-medium text-foreground">
            {t("workspace:libraryInstructions")}
          </span>
          <PencilIcon
            aria-hidden
            className="size-3 shrink-0 text-[var(--color-text-foreground-tertiary)] transition-colors duration-150 group-hover/instructions:text-foreground group-focus-visible/instructions:text-foreground motion-reduce:transition-none"
          />
        </span>
        <span
          data-testid="library-instructions-preview"
          className={cn(
            "line-clamp-3 whitespace-pre-line text-pretty text-ui-sm leading-snug wrap-anywhere",
            instructions ? "text-muted-foreground" : "text-[var(--color-text-foreground-tertiary)]",
          )}
        >
          {instructions || t("workspace:instructionsEveryThreadInThisHubFollows")}
        </span>
      </button>
      {project ? (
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
