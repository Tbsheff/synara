import { PROJECT_AGENT_DOCUMENT_MAX_BYTES } from "@synara/contracts";
import type { ProjectDocumentHead, ProjectId, ThreadId } from "@synara/contracts";
import {
  MEMORY_AUTO_DOCUMENT_PATH,
  MEMORY_DOCUMENT_PREFIX,
  MEMORY_THREAD_DOCUMENT_PREFIX,
  memoryThreadIdFromDocumentPath,
} from "@synara/shared/projectAgent";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import type { useProjectAgent } from "~/components/chat/project/useProjectAgent";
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
import { Switch } from "~/components/ui/switch";
import { useTranslation } from "~/i18n";
import {
  ArrowLeftIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  TrashCanIcon,
} from "~/lib/icons";
import { settleAttempt } from "~/lib/settle";
import { cn } from "~/lib/utils";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";

import { HubSettingsHeading, HubSettingsRow } from "./HubSettingsRow";
import { GroupTextFieldFrame, type HubTextFieldControl } from "./GroupTextFieldFrame";
import {
  formatCharacterCount,
  GROUP_GOAL_MAX_CHARS,
  memoryNoteDocumentPath,
  type GroupSettingsDraft,
} from "./groupSettingsDialog.logic";

import "~/components/hub/settingsrest.css";

const CELL_CLASS =
  "border-b border-[rgb(0_0_0/5%)] px-3 py-3 group-hover/row:first:rounded-l-[8px] group-hover/row:last:rounded-r-[8px] group-first/row:border-t group-hover/row:border-transparent group-hover/row:bg-[rgb(0_0_0/5%)] dark:border-[rgb(255_255_255/5%)] dark:group-hover/row:border-transparent dark:group-hover/row:bg-[rgb(255_255_255/7.5%)]";

const documentVersionKey = (document: ProjectDocumentHead) =>
  `${document.logicalPath}@${document.updatedAt}`;

const noteName = (document: ProjectDocumentHead) =>
  document.logicalPath.slice(document.logicalPath.lastIndexOf("/") + 1);

const RELATIVE_UNITS = [
  ["year", 31_536_000_000],
  ["month", 2_592_000_000],
  ["week", 604_800_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
] as const;

function formatUpdated(iso: string, locale: string | undefined) {
  const elapsed = Math.max(0, Date.now() - Date.parse(iso));
  const format = new Intl.RelativeTimeFormat(locale, { style: "short", numeric: "auto" });
  const match = RELATIVE_UNITS.find(([, size]) => elapsed >= size);
  return match
    ? format.format(-Math.floor(elapsed / match[1]), match[0])
    : format.format(0, "second");
}

const INDEX_LINE = /^- \[.*?\]\((memory\/[^()]+)\) — (.+)$/;

function parseMemoryIndex(content: string): ReadonlyMap<string, string> {
  const summaries = new Map<string, string>();
  for (const line of content.split("\n")) {
    const entry = line.match(INDEX_LINE);
    if (entry) summaries.set(entry[1]!, entry[2]!);
  }
  const heading = content.match(/^# (.+)$/m)?.[1];
  if (heading) summaries.set(MEMORY_AUTO_DOCUMENT_PATH, heading);
  return summaries;
}

function useMemorySummaries(
  readDocument: ReturnType<typeof useProjectAgent>["readDocument"],
  version: string,
) {
  const [summaries, setSummaries] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    let cancelled = false;
    void readDocument(MEMORY_AUTO_DOCUMENT_PATH).then(
      (read) => {
        if (!cancelled && read) setSummaries(parseMemoryIndex(read.document.content));
      },
      () => {
        if (!cancelled) setSummaries(new Map());
      },
    );
    return () => {
      cancelled = true;
    };
  }, [readDocument, version]);
  return summaries;
}

function formatKilobytes(bytes: number, locale: string | undefined) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1024);
}

function MemoryFileView(props: {
  readonly logicalPath: string;
  readonly updatedAt: string | undefined;
  readonly agent: ReturnType<typeof useProjectAgent>;
  readonly onBack: () => void;
  readonly onDelete: (() => void) | undefined;
}) {
  const { t, formatLocale } = useTranslation();
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const readDocument = props.agent.readDocument;
  const name = props.logicalPath.slice(props.logicalPath.lastIndexOf("/") + 1);

  useEffect(() => {
    backRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setContent(null);
    setError(null);
    void (async () => {
      try {
        const read = await readDocument(props.logicalPath);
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
  }, [props.logicalPath, props.updatedAt, readDocument, t]);

  const bytes = content === null ? null : new TextEncoder().encode(content).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex h-7 shrink-0 items-center justify-between gap-3">
        <button
          ref={backRef}
          type="button"
          className="hub-focus -ml-[9px] flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-[9px] text-hub font-hub-label text-hub-ink outline-none hover:bg-hub-ghost"
          onClick={props.onBack}
        >
          <ArrowLeftIcon className="-ml-1 size-5 shrink-0" aria-hidden />
          {t("workspace:hubMemory")}
        </button>
        {props.onDelete ? (
          <button
            type="button"
            className="hub-focus flex size-7 cursor-pointer items-center justify-center rounded-[8px] text-hub-ink outline-none hover:bg-hub-ghost"
            aria-label={t("workspace:hubNoteDeleteNamed", { note: name })}
            onClick={props.onDelete}
          >
            <TrashCanIcon className="size-5" aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="flex min-w-0 shrink-0 flex-wrap items-baseline gap-x-3">
        <h3 className="min-w-0 truncate text-hub font-hub-label text-hub-ink">{name}</h3>
        {props.updatedAt ? (
          <span className="text-hub-xs leading-[17px] text-hub-ink-2">
            {t("workspace:hubMemoryUpdated", {
              value0: formatUpdated(props.updatedAt, formatLocale),
            })}
          </span>
        ) : null}
        {bytes === null ? null : (
          <span className="flex items-center gap-2 self-center">
            <span aria-hidden className="h-1 w-12 overflow-hidden rounded-full bg-hub-accent/12">
              <span
                className="block h-full min-w-1 rounded-full bg-hub-accent"
                style={{ width: `${(bytes / PROJECT_AGENT_DOCUMENT_MAX_BYTES) * 100}%` }}
              />
            </span>
            <span className="text-hub-sm leading-[17px] tabular-nums text-hub-ink-2">
              {t("workspace:hubMemorySize", {
                used: formatKilobytes(bytes, formatLocale),
                total: formatKilobytes(PROJECT_AGENT_DOCUMENT_MAX_BYTES, formatLocale),
              })}
            </span>
          </span>
        )}
      </div>
      <div
        role="region"
        aria-label={name}
        tabIndex={0}
        className="hub-focus hub-memory-doc scroll-fade-y -ml-4 min-h-0 min-w-0 flex-1 overflow-y-auto pl-4 outline-none"
      >
        {error ? (
          <p className="text-hub text-hub-danger" role="alert">
            {error}
          </p>
        ) : content === null ? (
          <p className="text-hub text-hub-ink-2">{t("git:loading")}</p>
        ) : content.trim().length === 0 ? (
          <p className="text-hub text-hub-ink-2">{t("workspace:thisFileIsEmpty")}</p>
        ) : (
          <ChatMarkdown text={content} cwd={undefined} />
        )}
      </div>
    </div>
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

function MemoryTable(props: {
  readonly label: string;
  readonly documents: ReadonlyArray<ProjectDocumentHead>;
  readonly name: (document: ProjectDocumentHead) => string;
  readonly summary: (document: ProjectDocumentHead) => string | undefined;
  readonly onOpen: (logicalPath: string) => void;
}) {
  const { t, formatLocale } = useTranslation();
  return (
    <table
      aria-label={props.label}
      className="-mx-3 w-[calc(100%+24px)] table-fixed border-separate border-spacing-0 text-hub"
    >
      <colgroup>
        <col className="w-[40%]" />
        <col />
        <col className="w-40" />
      </colgroup>
      <tbody>
        {props.documents.map((document) => {
          const name = props.name(document);
          const summary = props.summary(document);
          return (
            <tr
              key={document.logicalPath}
              className="group/row cursor-pointer"
              onClick={() => props.onOpen(document.logicalPath)}
            >
              <td className={CELL_CLASS}>
                <button
                  type="button"
                  data-memory-path={document.logicalPath}
                  className="hub-focus block max-w-full cursor-pointer truncate rounded-[2px] text-left text-hub text-hub-ink underline decoration-hub-ink-3 underline-offset-[3px] outline-none"
                >
                  {name}
                </button>
              </td>
              <td className={cn(CELL_CLASS, "truncate text-hub-ink-2")} title={summary}>
                {summary}
              </td>
              <td className={cn(CELL_CLASS, "truncate text-hub-ink-2")}>
                {t("workspace:hubMemoryUpdated", {
                  value0: formatUpdated(document.updatedAt, formatLocale),
                })}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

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
  const goalId = useId();
  const threadSummaries = useStore((state) => state.sidebarThreadSummaryById);
  const [viewingPath, setViewingPath] = useState<string | null>(null);
  const [returnPath, setReturnPath] = useState<string | null>(null);
  const [threadsOpen, setThreadsOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteBusy, setNoteBusy] = useState(false);
  const [deletingDocument, setDeletingDocument] = useState<ProjectDocumentHead | null>(null);
  const [deletedVersions, setDeletedVersions] = useState<ReadonlySet<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (viewingPath !== null || returnPath === null) return;
    const root = rootRef.current;
    const row =
      root?.querySelector<HTMLElement>(`[data-memory-path="${CSS.escape(returnPath)}"]`) ??
      root?.querySelector<HTMLElement>("[data-memory-path]");
    row?.focus();
    setReturnPath(null);
  }, [returnPath, viewingPath]);

  const documents = props.agent.documents.filter(
    (document) => !deletedVersions.has(documentVersionKey(document)),
  );
  const indexDocument = documents.find(
    (document) => document.logicalPath === MEMORY_AUTO_DOCUMENT_PATH,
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
  const summaries = useMemorySummaries(props.agent.readDocument, indexDocument?.updatedAt ?? "");

  const viewing = documents.find((document) => document.logicalPath === viewingPath);

  const openDocument = (logicalPath: string) => setViewingPath(logicalPath);
  const closeDocument = () => {
    setReturnPath(viewingPath);
    setViewingPath(null);
  };

  const submitNote = () => {
    const note = noteDraft.trim();
    if (note.length === 0 || noteBusy || !props.configured) return;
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

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submitNote();
  };

  const summaryOf = (document: ProjectDocumentHead) => {
    const indexed = summaries.get(document.logicalPath);
    if (indexed) return indexed;
    const threadId = memoryThreadIdFromDocumentPath(document.logicalPath);
    return threadId === null ? undefined : threadSummaries[threadId as ThreadId]?.title;
  };

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col">
      <div
        className={cn(
          "min-h-0 flex-1 p-4",
          viewingPath === null ? "scroll-fade-y overflow-y-auto" : "flex flex-col",
        )}
      >
        {viewingPath !== null ? (
          <MemoryFileView
            key={viewingPath}
            logicalPath={viewingPath}
            updatedAt={viewing?.updatedAt}
            agent={props.agent}
            onBack={closeDocument}
            onDelete={
              viewing && viewing.logicalPath !== MEMORY_AUTO_DOCUMENT_PATH
                ? () => setDeletingDocument(viewing)
                : undefined
            }
          />
        ) : (
          <div>
            <div className="flex flex-col gap-3 py-3">
              <div className="flex flex-col gap-1">
                <label htmlFor={goalId} className="text-hub leading-none text-hub-ink">
                  {t("workspace:hubInitialGoal")}
                </label>
                <p id={`${goalId}-help`} className="text-hub text-hub-ink-2">
                  {t("workspace:hubInitialGoalDescription")}
                </p>
              </div>
              <GroupTextFieldFrame control={goal}>
                <textarea
                  id={goalId}
                  aria-describedby={`${goalId}-help`}
                  value={goal.value}
                  maxLength={GROUP_GOAL_MAX_CHARS}
                  placeholder={t("workspace:hubGoalPlaceholder")}
                  onChange={(event) => goal.onChange(event.target.value)}
                  className="hub-focus block h-20 min-h-20 w-full resize-y rounded-[8px] border-0 bg-hub-field px-3 py-2 text-hub text-hub-ink outline-none placeholder:text-hub-ink-3 hover:bg-hub-field-hover"
                />
              </GroupTextFieldFrame>
              <div className="flex h-7 items-center justify-end text-hub-sm leading-[17px] tabular-nums text-hub-ink-2">
                {formatCharacterCount(goal.value, GROUP_GOAL_MAX_CHARS)}
              </div>
            </div>

            <HubSettingsHeading className="pb-0">{t("workspace:autoMemory")}</HubSettingsHeading>
            <p className="pt-1 pb-3 text-hub text-hub-ink-2">
              {t("workspace:hubAutoMemoryDescription")}
            </p>

            <div className="flex flex-col gap-7">
              <section className="flex flex-col gap-2">
                <h4 className="flex h-7 items-center text-hub font-hub-heading text-hub-ink">
                  {t("workspace:hubMemoryReadEveryThread")}
                </h4>
                {indexDocument ? (
                  <MemoryTable
                    label={t("workspace:hubMemoryReadEveryThread")}
                    documents={[indexDocument]}
                    name={noteName}
                    summary={summaryOf}
                    onOpen={openDocument}
                  />
                ) : (
                  <button
                    type="button"
                    data-memory-path={MEMORY_AUTO_DOCUMENT_PATH}
                    className="hub-focus w-fit cursor-pointer rounded-[2px] py-3 text-hub text-hub-ink underline decoration-hub-ink-3 underline-offset-[3px] outline-none"
                    onClick={() => openDocument(MEMORY_AUTO_DOCUMENT_PATH)}
                  >
                    MEMORY.md
                  </button>
                )}
              </section>

              <section className="flex flex-col gap-2">
                <h4 className="flex h-7 items-center text-hub font-hub-heading text-hub-ink">
                  {t("workspace:memoryFiles")}
                </h4>
                {memoryDocuments.length === 0 ? (
                  <p className="py-3 text-hub text-hub-ink-2">{t("workspace:noMemoryFilesYet")}</p>
                ) : (
                  <MemoryTable
                    label={t("workspace:memoryFiles")}
                    documents={memoryDocuments}
                    name={noteName}
                    summary={summaryOf}
                    onOpen={openDocument}
                  />
                )}
              </section>

              {threadDocuments.length > 0 ? (
                <section className="flex flex-col gap-2">
                  <h4>
                    <button
                      type="button"
                      aria-expanded={threadsOpen}
                      className="hub-focus flex h-7 cursor-pointer items-center gap-1 rounded-[8px] text-hub font-hub-heading text-hub-ink outline-none"
                      onClick={() => setThreadsOpen((open) => !open)}
                    >
                      {t("workspace:threadMemory", { value0: threadDocuments.length })}
                      <ChevronDownIcon
                        className={cn("size-4 shrink-0", !threadsOpen && "-rotate-90")}
                        aria-hidden
                      />
                    </button>
                  </h4>
                  {threadsOpen ? (
                    <MemoryTable
                      label={t("workspace:threadMemory", { value0: threadDocuments.length })}
                      documents={threadDocuments}
                      name={noteName}
                      summary={summaryOf}
                      onOpen={openDocument}
                    />
                  ) : null}
                </section>
              ) : null}
            </div>

            <div id="setting-write-memory-notes" className="pt-4">
              <HubSettingsRow
                label={t("workspace:writeMemoryNotes")}
                description={t("workspace:notesTheCoordinatorWritesItselfAsItWorksIn")}
              >
                <Switch
                  className="hub-switch"
                  checked={draft.autoMemoryEnabled}
                  onCheckedChange={(checked) => onChange({ autoMemoryEnabled: Boolean(checked) })}
                  aria-label={t("workspace:writeMemoryNotes")}
                />
              </HubSettingsRow>
            </div>
          </div>
        )}
      </div>

      {props.configured ? (
        <div className="shrink-0 px-6 pt-2 pb-6">
          {noteError ? (
            <p
              className="flex items-start gap-1.5 px-4 pb-2 text-hub-sm text-hub-danger"
              role="alert"
            >
              <CircleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{noteError}</span>
            </p>
          ) : null}
          <div className="hub-composer flex min-h-[50px] items-end gap-2 rounded-[24px] py-2 pr-2 pl-4">
            <textarea
              rows={1}
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              onKeyDown={onComposerKeyDown}
              placeholder={t("workspace:noteThatReleasesGoOutOnTuesdays")}
              aria-label={t("workspace:addAMemoryNote")}
              className="field-sizing-content max-h-[120px] min-h-5 min-w-0 flex-1 resize-none self-center border-0 bg-transparent p-0 text-hub text-hub-ink outline-none placeholder:text-hub-ink-2"
            />
            <button
              type="button"
              aria-label={t("workspace:saveMemoryNote")}
              title={t("workspace:saveNote")}
              disabled={noteDraft.trim().length === 0 || noteBusy}
              onClick={submitNote}
              className="hub-focus flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-hub-primary text-hub-primary-ink outline-none disabled:cursor-not-allowed disabled:bg-hub-ghost disabled:text-hub-ink-2"
            >
              <ArrowUpIcon className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}

      <DeleteMemoryNoteDialog
        projectId={props.projectId}
        document={deletingDocument}
        onClose={() => setDeletingDocument(null)}
        onDeleted={(document) => {
          setDeletedVersions((current) => new Set([...current, documentVersionKey(document)]));
          if (viewingPath === document.logicalPath) closeDocument();
          props.onSettingSaved?.();
          void props.agent.load();
        }}
      />
    </div>
  );
}
