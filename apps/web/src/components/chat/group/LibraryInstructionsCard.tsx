import type { ProjectId } from "@synara/contracts";
import { lazy, useEffect, useState } from "react";

import { useProjectInstructionsSource } from "~/components/chat/project/useProjectInstructionsSource";
import { useProjectAgentSummariesStore } from "~/components/chat/project/useProjectAgentSummaries";
import { MountOnFirstOpen } from "~/components/MountOnFirstOpen";
import { useTranslation } from "~/i18n";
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
        aria-label={t("workspace:libraryEditInstructions")}
        className="group/instructions block h-24 w-full shrink-0 cursor-pointer overflow-hidden rounded-xl bg-foreground/[0.05] px-3 pt-3 text-left outline-hidden transition-colors duration-150 motion-reduce:transition-none hover:bg-foreground/[0.08] focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => setOpen(true)}
      >
        <span className="block h-full rounded-t-lg border border-b-0 border-[color:var(--color-border)] bg-card px-3 pt-2.5">
          <span className="block text-ui font-medium text-foreground">
            {t("workspace:libraryInstructions")}
          </span>
          <span
            data-testid="library-instructions-preview"
            className={cn(
              "mt-0.5 min-h-[3lh] line-clamp-3 whitespace-pre-line text-ui-sm text-muted-foreground wrap-anywhere",
              "[mask-image:linear-gradient(to_bottom,black_45%,transparent)]",
            )}
          >
            {instructions || t("workspace:instructionsEveryThreadInThisHubFollows")}
          </span>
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
