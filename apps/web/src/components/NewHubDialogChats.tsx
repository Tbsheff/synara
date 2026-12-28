import type { ThreadId } from "@synara/contracts";
import { useRef, useState } from "react";

import { getFormatLocale, useTranslation } from "~/i18n";
import { hubChatItem, type HubContextItem } from "~/lib/hubCreation";
import { ChatBubbleIcon, SearchIcon } from "~/lib/icons";
import { isOrdinarySpaceProject } from "~/lib/spaces";
import { cn } from "~/lib/utils";
import { useStore } from "~/store";
import { useWorkspacePathsStore } from "~/workspacePathsStore";
import { useProjectAgentSummaries } from "./chat/project/useProjectAgentSummaries";
import { HUB_PRIMARY_BUTTON_CLASS, HUB_SECONDARY_BUTTON_CLASS } from "./hub/hubStyles";
import { formatHubTime } from "./HubsPage.logic";
import { activityAt, addableChats, type AddableChat } from "./NewHubDialog.logic";
import { HubDialogHeader } from "./NewHubDialogContext";
import { mayBelongToGroup } from "./Sidebar.logic";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogPopup } from "./ui/dialog";

interface NewHubDialogChatsProps {
  readonly open: boolean;
  readonly addedThreadIds: readonly ThreadId[];
  readonly sourceThreadId: ThreadId | null;
  readonly onClose: () => void;
  readonly onAdd: (chats: readonly HubContextItem[]) => void;
}

export function NewHubDialogChats(props: NewHubDialogChatsProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogPopup
        className="hub-dialog hub-new-dialog max-w-[520px]"
        showCloseButton={false}
        bottomStickOnMobile={false}
        initialFocus={searchRef}
      >
        <ChatPicker {...props} searchRef={searchRef} />
      </DialogPopup>
    </Dialog>
  );
}

function useAddableChats(): AddableChat[] {
  const projects = useStore((state) => state.projects);
  const threadsById = useStore((state) => state.sidebarThreadSummaryById);
  const { summariesByProjectId, membersLoaded } = useProjectAgentSummaries();
  const paths = {
    homeDir: useWorkspacePathsStore((state) => state.homeDir),
    chatWorkspaceRoot: useWorkspacePathsStore((state) => state.chatWorkspaceRoot),
    studioWorkspaceRoot: useWorkspacePathsStore((state) => state.studioWorkspaceRoot),
    groupsWorkspaceRoot: useWorkspacePathsStore((state) => state.groupsWorkspaceRoot),
  };
  const repositoryIds = new Set(
    projects.filter((project) => isOrdinarySpaceProject(project, paths)).map(({ id }) => id),
  );
  const groupProjectIds = new Set(summariesByProjectId.keys());
  const coordinatorThreadIds = new Set(
    [...summariesByProjectId.values()].flatMap((summary) => summary.coordinatorThreadId ?? []),
  );
  return addableChats({
    threads: Object.values(threadsById).filter((thread) => thread !== undefined),
    repositoryIds,
    belongsToHub: (thread) =>
      mayBelongToGroup({
        threadId: thread.id,
        projectId: thread.projectId,
        creationSource: thread.creationSource,
        sourceThreadId: thread.sourceThreadId,
        groupProjectIds,
        summariesByProjectId,
        coordinatorThreadIds,
        membersLoaded,
      }),
  });
}

function ChatPicker({
  addedThreadIds,
  sourceThreadId,
  searchRef,
  onClose,
  onAdd,
}: NewHubDialogChatsProps & { readonly searchRef: React.RefObject<HTMLInputElement | null> }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<ThreadId>>(() => new Set());
  const [openedAtMs] = useState(() => Date.now());
  const unavailable = new Set([...addedThreadIds, ...(sourceThreadId ? [sourceThreadId] : [])]);
  const chats = useAddableChats().filter(({ thread }) => !unavailable.has(thread.id));
  const trimmedQuery = query.trim();
  const shown = chats.filter(({ thread }) =>
    thread.title.toLocaleLowerCase().includes(trimmedQuery.toLocaleLowerCase()),
  );
  const chosen = chats.filter(({ thread, running }) => picked.has(thread.id) && !running);

  return (
    <>
      <HubDialogHeader title={t("workspace:hubAddChats")} />
      <div className="flex min-h-0 flex-col gap-3 px-6 pt-2">
        <div className="hub-field flex h-10 shrink-0 items-center gap-3 rounded-[10px] bg-hub-field px-4">
          <SearchIcon className="size-4 shrink-0 text-hub-ink-2" aria-hidden />
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder={t("workspace:hubAddChatsSearch")}
            aria-label={t("workspace:hubAddChatsSearch")}
            className="h-full min-w-0 flex-1 appearance-none bg-transparent text-hub-md text-hub-ink outline-none placeholder:text-hub-ink-3"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="h-72 shrink overflow-y-auto rounded-[12px] border border-black/8 p-1 dark:border-white/4">
          {shown.length > 0 ? (
            shown.map(({ thread, running }) => (
              <label
                key={thread.id}
                className="flex h-9 cursor-pointer items-center gap-3 rounded-[6px] px-2 hover:bg-hub-ghost has-[[data-disabled]]:cursor-default has-[[data-disabled]]:hover:bg-transparent"
              >
                <Checkbox
                  className="size-5 rounded-[5px] border-[var(--hub-button-hover)] bg-transparent sm:size-5 dark:not-data-checked:bg-transparent"
                  checked={picked.has(thread.id) && !running}
                  disabled={running}
                  onCheckedChange={(checked) =>
                    setPicked((current) => {
                      const next = new Set(current);
                      if (checked) next.add(thread.id);
                      else next.delete(thread.id);
                      return next;
                    })
                  }
                />
                <ChatBubbleIcon className="size-4 shrink-0 text-hub-ink-2" aria-hidden />
                <span
                  className={`min-w-0 flex-1 truncate text-hub ${running ? "text-hub-ink-3" : "text-hub-ink"}`}
                >
                  {thread.title}
                </span>
                <span className="shrink-0 text-hub-sm text-hub-ink-2">
                  {running
                    ? t("workspace:hubAddChatsRunning")
                    : formatHubTime(activityAt(thread), openedAtMs, getFormatLocale())}
                </span>
              </label>
            ))
          ) : (
            <p className="px-3 py-12 text-center text-hub text-hub-ink-2">
              {trimmedQuery
                ? t("workspace:hubAddChatsNoMatch", { query: trimmedQuery })
                : t("workspace:hubAddChatsNone")}
            </p>
          )}
        </div>
        <p className="shrink-0 text-hub-sm leading-[calc(17/13)] text-hub-ink-2">
          {t("workspace:hubAddChatsNote")}
        </p>
      </div>
      <div className="flex shrink-0 justify-end gap-2 px-6 pt-6 pb-6">
        <button type="button" className={HUB_SECONDARY_BUTTON_CLASS} onClick={onClose}>
          {t("common:form_cancel")}
        </button>
        <button
          type="button"
          className={cn(
            HUB_PRIMARY_BUTTON_CLASS,
            "disabled:bg-hub-fill disabled:text-hub-ink-3 disabled:opacity-100",
          )}
          disabled={chosen.length === 0}
          onClick={() => onAdd(chosen.map(({ thread }) => hubChatItem(thread.id, thread.title)))}
        >
          {t("workspace:hubAddChatsAdd")}
        </button>
      </div>
    </>
  );
}
