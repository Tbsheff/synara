import type { ProjectDocumentHead, ProjectId } from "@synara/contracts";
import {
  MEMORY_AUTO_DOCUMENT_PATH,
  MEMORY_DOCUMENT_PREFIX,
  MEMORY_THREAD_DOCUMENT_PREFIX,
} from "@synara/shared/projectAgent";
import { useEffect, useRef, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import type { useProjectAgent } from "~/components/chat/project/useProjectAgent";
import { EnvironmentCollapsibleSection } from "~/components/chat/environment/EnvironmentRow";
import {
  SettingsEmptyState,
  SettingsListRow,
  SettingsRow,
  SettingsSectionShell,
} from "~/components/settings/SettingsPanelPrimitives";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { IconButton } from "~/components/ui/icon-button";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { ArrowUpIcon, CircleAlertIcon } from "~/lib/icons";
import { formatRelativeTime } from "~/lib/relativeTime";
import { settleAttempt } from "~/lib/settle";
import { readNativeApi } from "~/nativeApi";

import { CharacterCountTextarea } from "./CharacterCountTextarea";
import { GroupTextFieldFrame, type HubTextFieldControl } from "./GroupTextFieldFrame";
import {
  GROUP_GOAL_MAX_CHARS,
  memoryNoteDocumentPath,
  type GroupSettingsDraft,
} from "./groupSettingsDialog.logic";
import { useTranslation } from "~/i18n";

function MemoryDocumentDialog(props: {
  readonly logicalPath: string | null;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();

  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = props.logicalPath !== null;
  const readDocument = props.agent.readDocument;

  useEffect(() => {
    const logicalPath = props.logicalPath;
    if (!open || !logicalPath) return;
    let cancelled = false;
    setContent(null);
    setError(null);
    void (async () => {
      try {
        const read = await readDocument(logicalPath);
        if (cancelled) return;
        if (!read) {
          setError(t("workspace:projectCoordinatorIsUnavailable"));
          return;
        }
        setContent(read.document.content);
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : t("workspace:failedToLoadThisFile"));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, props.logicalPath, readDocument, t]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
    >
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-ui-lg">{props.logicalPath}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {error ? (
            <p className="text-ui text-destructive" role="alert">
              {error}
            </p>
          ) : content === null ? (
            <p className="text-ui text-muted-foreground">{t("git:loading")}</p>
          ) : content.trim().length === 0 ? (
            <p className="text-ui text-muted-foreground">{t("workspace:thisFileIsEmpty")}</p>
          ) : (
            <ChatMarkdown text={content} cwd={undefined} className="pull-request-prose" />
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

function DeleteMemoryNoteDialog(props: {
  readonly projectId: ProjectId;
  readonly document: ProjectDocumentHead | null;
  readonly onClose: () => void;
  readonly onDeleted: (document: ProjectDocumentHead) => void;
}) {
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const document = props.document;

  const close = () => {
    setError(null);
    props.onClose();
  };

  const confirm = () => {
    if (!document || deleting) return;
    setDeleting(true);
    setError(null);
    void settleAttempt(
      async () => {
        const projectAgent = readNativeApi()?.projectAgent;
        if (!projectAgent) throw new Error(t("workspace:projectCoordinatorIsUnavailable"));
        await projectAgent.forget({
          requestId: crypto.randomUUID(),
          projectId: props.projectId,
          path: document.logicalPath,
        });
        props.onDeleted(document);
        props.onClose();
      },
      (cause) =>
        setError(cause instanceof Error ? cause.message : t("workspace:hubNoteCouldNotDelete")),
      () => setDeleting(false),
    );
  };

  return (
    <AlertDialog
      open={document !== null}
      onOpenChange={(next) => {
        if (!next && !deleting) close();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("workspace:hubNoteDeleteTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("workspace:hubNoteDeleteDescription", {
              note: document?.logicalPath.slice(MEMORY_DOCUMENT_PREFIX.length) ?? "",
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p className="flex items-start gap-1.5 px-5 text-ui-sm text-destructive" role="alert">
            <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" size="sm" disabled={deleting} />}>
            {t("common:form_cancel")}
          </AlertDialogClose>
          <Button size="sm" variant="destructive" disabled={deleting} onClick={confirm}>
            {t("workspace:hubNoteDelete")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}

function MemoryFileRow(props: {
  readonly document: ProjectDocumentHead;
  readonly prefix: string;
  readonly onView: (logicalPath: string) => void;
  readonly onDelete: (document: ProjectDocumentHead) => void;
}) {
  const { t, formatLocale } = useTranslation();
  const name = props.document.logicalPath.slice(props.prefix.length);
  return (
    <SettingsListRow
      title={name}
      description={
        <span className="tabular-nums">
          {formatRelativeTime(props.document.updatedAt, undefined, formatLocale)}
        </span>
      }
      actions={
        <>
          <Button
            size="xs"
            variant="outline"
            onClick={() => props.onView(props.document.logicalPath)}
          >
            {t("common:diff_view")}
          </Button>
          <Button
            size="xs"
            variant="destructive-outline"
            aria-label={t("workspace:hubNoteDeleteNamed", { note: name })}
            onClick={() => props.onDelete(props.document)}
          >
            {t("workspace:hubNoteDelete")}
          </Button>
        </>
      }
    />
  );
}

const documentVersionKey = (document: ProjectDocumentHead) =>
  `${document.logicalPath}@${document.updatedAt}`;

export function GroupMemorySection(props: {
  readonly projectId: ProjectId;
  readonly configured: boolean;
  readonly draft: GroupSettingsDraft;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly goal: HubTextFieldControl;
  readonly onChange: (patch: Partial<GroupSettingsDraft>) => void;
  readonly onSettingSaved?: (() => void) | undefined;
}) {
  const { t } = useTranslation();

  const { draft, onChange, goal } = props;
  const [viewingPath, setViewingPath] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteBusy, setNoteBusy] = useState(false);
  const [deletingDocument, setDeletingDocument] = useState<ProjectDocumentHead | null>(null);
  const [deletedVersions, setDeletedVersions] = useState<ReadonlySet<string>>(new Set());
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const captureFocusOrigin = () => {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };

  const restoreFocusOrigin = () => {
    const origin = returnFocusRef.current;
    returnFocusRef.current = null;
    if (origin) {
      requestAnimationFrame(() => {
        if (origin.isConnected) origin.focus();
      });
    }
  };

  const openDocument = (logicalPath: string) => {
    captureFocusOrigin();
    setViewingPath(logicalPath);
  };

  const requestDeleteDocument = (document: ProjectDocumentHead) => {
    captureFocusOrigin();
    setDeletingDocument(document);
  };

  const documents = props.agent.documents.filter(
    (document) => !deletedVersions.has(documentVersionKey(document)),
  );
  const memoryDocuments = documents.filter(
    (document) =>
      document.logicalPath.startsWith(MEMORY_DOCUMENT_PREFIX) &&
      document.logicalPath !== MEMORY_AUTO_DOCUMENT_PATH &&
      !document.logicalPath.startsWith(MEMORY_THREAD_DOCUMENT_PREFIX),
  );
  const threadDocuments = documents.filter((document) =>
    document.logicalPath.startsWith(MEMORY_THREAD_DOCUMENT_PREFIX),
  );

  const submitNote = () => {
    const note = noteDraft.trim();
    if (note.length === 0 || noteBusy) return;
    setNoteBusy(true);
    setNoteError(null);
    void props.agent
      .writeDocument({
        logicalPath: memoryNoteDocumentPath(note),
        content: `${note}\n`,
      })
      .then(() => {
        setNoteDraft("");
        props.onSettingSaved?.();
      })
      .catch((cause: unknown) => {
        setNoteError(cause instanceof Error ? cause.message : t("workspace:couldNotSaveTheNote"));
      })
      .finally(() => setNoteBusy(false));
  };

  return (
    <div className="space-y-6">
      <SettingsSectionShell title="chat:goal">
        <GroupTextFieldFrame control={goal}>
          <CharacterCountTextarea
            value={goal.value}
            maxChars={GROUP_GOAL_MAX_CHARS}
            helper={t("workspace:hubGoalHelper")}
            placeholder={t("workspace:whatShouldThisHubAccomplish")}
            aria-label={t("workspace:hubGoal")}
            onChange={(event) => goal.onChange(event.target.value)}
          />
        </GroupTextFieldFrame>
      </SettingsSectionShell>

      <SettingsSectionShell title="workspace:autoMemory">
        <div className="divide-y divide-[var(--app-surface-divider)] border-t border-[var(--app-surface-divider)] [&>[data-slot=settings-row]]:px-0">
          <SettingsRow
            id="setting-write-memory-notes"
            title="workspace:writeMemoryNotes"
            description="workspace:notesTheCoordinatorWritesItselfAsItWorksIn"
            control={
              <Switch
                checked={draft.autoMemoryEnabled}
                onCheckedChange={(checked) => onChange({ autoMemoryEnabled: Boolean(checked) })}
                aria-label={t("workspace:writeMemoryNotes")}
              />
            }
          />
          <SettingsListRow
            title="MEMORY.md"
            description={t("workspace:theCoordinatorSRunningMemoryForThisHub")}
            actions={
              <Button
                size="xs"
                variant="outline"
                onClick={() => openDocument(MEMORY_AUTO_DOCUMENT_PATH)}
              >
                {t("common:diff_view")}
              </Button>
            }
          />
        </div>
      </SettingsSectionShell>

      <SettingsSectionShell title="workspace:memoryFiles">
        {memoryDocuments.length === 0 ? (
          <SettingsEmptyState layout="status">{t("workspace:noMemoryFilesYet")}</SettingsEmptyState>
        ) : (
          <div className="divide-y divide-[var(--app-surface-divider)] border-t border-[var(--app-surface-divider)] [&>[data-slot=settings-row]]:px-0">
            {memoryDocuments.map((document) => (
              <MemoryFileRow
                key={document.logicalPath}
                document={document}
                prefix={MEMORY_DOCUMENT_PREFIX}
                onView={openDocument}
                onDelete={requestDeleteDocument}
              />
            ))}
          </div>
        )}
        {threadDocuments.length > 0 ? (
          <div className="mt-3">
            <EnvironmentCollapsibleSection
              label={t("workspace:threadMemory", { value0: threadDocuments.length })}
              defaultOpen={false}
            >
              <div className="divide-y divide-[var(--app-surface-divider)] border-t border-[var(--app-surface-divider)] [&>[data-slot=settings-row]]:px-0">
                {threadDocuments.map((document) => (
                  <MemoryFileRow
                    key={document.logicalPath}
                    document={document}
                    prefix={MEMORY_THREAD_DOCUMENT_PREFIX}
                    onView={openDocument}
                    onDelete={requestDeleteDocument}
                  />
                ))}
              </div>
            </EnvironmentCollapsibleSection>
          </div>
        ) : null}
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <Input
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submitNote();
                }
              }}
              placeholder={t("workspace:noteThatReleasesGoOutOnTuesdays")}
              aria-label={t("workspace:addAMemoryNote")}
              disabled={!props.configured}
            />
            <IconButton
              type="button"
              label={t("workspace:saveMemoryNote")}
              tooltip={t("workspace:saveNote")}
              disabled={!props.configured || noteDraft.trim().length === 0 || noteBusy}
              onClick={submitNote}
            >
              <ArrowUpIcon className="size-4" />
            </IconButton>
          </div>
          <p className="mt-1.5 px-1 text-ui-sm text-muted-foreground text-pretty">
            {t("workspace:notesApplyImmediately")}
          </p>
          {noteError ? (
            <p
              className="mt-1 flex items-start gap-1.5 px-1 text-ui-sm text-destructive"
              role="alert"
            >
              <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{noteError}</span>
            </p>
          ) : null}
        </div>
      </SettingsSectionShell>

      <MemoryDocumentDialog
        logicalPath={viewingPath}
        agent={props.agent}
        onClose={() => {
          setViewingPath(null);
          restoreFocusOrigin();
        }}
      />
      <DeleteMemoryNoteDialog
        projectId={props.projectId}
        document={deletingDocument}
        onClose={() => {
          setDeletingDocument(null);
          restoreFocusOrigin();
        }}
        onDeleted={(document) => {
          setDeletedVersions((current) => new Set([...current, documentVersionKey(document)]));
          props.onSettingSaved?.();
          void props.agent.load();
        }}
      />
    </div>
  );
}
