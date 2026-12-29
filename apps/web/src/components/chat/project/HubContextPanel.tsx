import type { ProjectId, ThreadId } from "@synara/contracts";
import { PROJECT_CONTEXT_PREVIEW_DOCUMENTS } from "@synara/shared/projectAgent";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { ENVIRONMENT_PANEL_RECAP_MARKDOWN_CLASS_NAME } from "~/components/chat/environment/environmentPanelStyles";
import { abbreviateHomePath } from "~/components/sidebarHoverCardAnchors";
import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { useStore } from "~/store";
import { useWorkspacePathsStore } from "~/workspacePathsStore";

import type { GroupSettingsSection } from "../group/groupSettingsDialog.logic";
import type { LibraryExtraRow } from "../group/LibraryBrowser";
import { LibraryViewerDialog } from "../group/LibraryDialogs";
import { readCachedProjectAgentDocument, type useProjectAgent } from "./useProjectAgent";

const LazyLibraryBrowser = lazy(() =>
  import("../group/LibraryBrowser").then((module) => ({ default: module.LibraryBrowser })),
);

const HUB_READ_ONLY_DOCUMENTS = PROJECT_CONTEXT_PREVIEW_DOCUMENTS.filter(
  (document) => !document.editable,
);

type HubDocument = (typeof HUB_READ_ONLY_DOCUMENTS)[number];

export function HubContextPanel({
  open,
  active,
  projectId,
  memberThreadIds,
  agent,
  onOpenSettings,
}: {
  readonly open: boolean;
  readonly active: boolean;
  readonly projectId: ProjectId;
  readonly memberThreadIds: ReadonlySet<ThreadId>;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly onOpenSettings: (section: GroupSettingsSection | undefined) => void;
}) {
  const { t } = useTranslation();
  const libraryThreadIds = useMemo(() => [...memberThreadIds], [memberThreadIds]);
  const projects = useStore((state) => state.projects);
  const homeDir = useWorkspacePathsStore((state) => state.homeDir);
  const [openDocument, setOpenDocument] = useState<HubDocument | null>(null);

  const manageRepositories = () => onOpenSettings("environment");
  const linkedRows: LibraryExtraRow[] = (agent.overview?.linkedProjectIds ?? []).map((id) => {
    const project = projects.find((entry) => entry.id === id);
    return {
      id,
      name: project?.name ?? t("workspace:libraryMissingRepository"),
      suffix: project ? abbreviateHomePath(project.cwd, homeDir) : undefined,
      kind: t("workspace:libraryLinkedFolder"),
      glyph: "linked",
      actions: [
        {
          id: "manage",
          label: t("workspace:libraryManageInSettings"),
          onSelect: manageRepositories,
        },
      ],
      onOpen: manageRepositories,
    };
  });

  const editedAt = (logicalPath: string) =>
    agent.documents.find((document) => document.logicalPath === logicalPath)?.updatedAt;
  const openMemory = () => onOpenSettings("memory");
  const documentRows: LibraryExtraRow[] = [
    {
      id: "memory",
      name: t("workspace:hubMemory"),
      kind: t("workspace:libraryHubDocument"),
      glyph: "document",
      actions: [
        { id: "manage", label: t("workspace:libraryManageInSettings"), onSelect: openMemory },
      ],
      onOpen: openMemory,
    },
    ...HUB_READ_ONLY_DOCUMENTS.map((document): LibraryExtraRow => {
      const show = () => setOpenDocument(document);
      return {
        id: document.logicalPath,
        name: document.label,
        kind: t("workspace:libraryHubDocument"),
        glyph: "document",
        editedAt: editedAt(document.logicalPath),
        actions: [{ id: "quick-look", label: t("workspace:libraryQuickLook"), onSelect: show }],
        onOpen: show,
      };
    }),
  ];

  return (
    <section
      aria-label={t("workspace:hubContext")}
      data-testid="hub-context-library"
      className="flex h-full min-h-0 flex-col"
    >
      <Suspense fallback={null}>
        <LazyLibraryBrowser
          key={projectId}
          open={open && active}
          projectId={projectId}
          memberThreadIds={libraryThreadIds}
          linkedRows={linkedRows}
          documentRows={documentRows}
          onOpenSettings={onOpenSettings}
        />
      </Suspense>
      {openDocument ? (
        <LibraryViewerDialog
          open={open && active}
          onClose={() => setOpenDocument(null)}
          tag="MD"
          name={openDocument.label}
        >
          <HubDocumentBody
            key={openDocument.logicalPath}
            logicalPath={openDocument.logicalPath}
            projectId={projectId}
            agent={agent}
          />
        </LibraryViewerDialog>
      ) : null}
    </section>
  );
}

function HubDocumentBody({
  logicalPath,
  projectId,
  agent,
}: {
  readonly logicalPath: string;
  readonly projectId: ProjectId;
  readonly agent: ReturnType<typeof useProjectAgent>;
}) {
  const { t } = useTranslation();
  const [body, setBody] = useState(
    () => readCachedProjectAgentDocument(projectId, logicalPath)?.document.content ?? "",
  );
  const [problem, setProblem] = useState<string | null>(null);
  const readDocument = agent.readDocument;
  const savedRevision = agent.documents.find(
    (document) => document.logicalPath === logicalPath,
  )?.revision;

  useEffect(() => {
    let current = true;
    void readDocument(logicalPath).then(
      (read) => {
        if (!current || !read) return;
        setBody(read.document.content);
        setProblem(read.head.conflictPending ? t("workspace:libraryDocumentChanged") : null);
      },
      (cause: unknown) => {
        if (!current) return;
        setProblem(cause instanceof Error ? cause.message : t("workspace:libraryDocumentFailed"));
      },
    );
    return () => {
      current = false;
    };
  }, [readDocument, logicalPath, savedRevision, t]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-4">
      {problem ? (
        <p className="pb-3 text-hub text-pretty text-hub-danger" role="alert">
          {problem}
        </p>
      ) : null}
      {body.trim().length > 0 ? (
        <ChatMarkdown
          text={body}
          cwd={undefined}
          isStreaming={false}
          className={cn(ENVIRONMENT_PANEL_RECAP_MARKDOWN_CLASS_NAME, "pull-request-prose")}
        />
      ) : (
        <p className="text-hub text-hub-ink-2">{t("workspace:nothingHereYet")}</p>
      )}
    </div>
  );
}
