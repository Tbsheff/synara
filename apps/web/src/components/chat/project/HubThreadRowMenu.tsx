import type { ProjectId, ThreadId } from "@synara/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, useMemo, useState } from "react";

import { useAppSettings } from "~/appSettings";
import { useComposerDraftStore } from "~/composerDraftStore";
import { HubMenuPopup } from "~/components/hub/HubMenuPopup";
import { RenameThreadDialog } from "~/components/RenameThreadDialog";
import { Menu, MenuItem, MenuSeparator } from "~/components/ui/menu";
import { toastManager } from "~/components/ui/toast";
import { useCopyThreadIdToClipboard } from "~/hooks/useCopyToClipboard";
import { useHubViewStateStore } from "~/hubViewStateStore";
import { useTranslation } from "~/i18n";
import { deleteActiveThreadFromClient } from "~/lib/activeThreadDelete";
import { createClientPointMenuAnchor } from "~/lib/clientPointMenuAnchor";
import { gitRemoveWorktreeMutationOptions } from "~/lib/gitReactQuery";
import { dispatchThreadRename } from "~/lib/threadRename";
import { popOutThreadInMiniChat } from "~/miniChat/miniChatRequests";
import { isMiniChatAvailable } from "~/miniChat/miniChatWindow";
import { readNativeApi } from "~/nativeApi";
import { usePinnedThreadsStore } from "~/pinnedThreadsStore";
import { useSplitViewStore } from "~/splitViewStore";
import { useStore } from "~/store";
import { useTemporaryThreadStore } from "~/temporaryThreadStore";
import { useTerminalStateStore } from "~/terminalStateStore";

import type { GroupThreadRow } from "./groupOverview.logic";
import type { HubMenuAnchor } from "./HubThreadRow";
import { reopenHubThread, resolveHubThread } from "./hubThreadResolve";
import type { useProjectAgent } from "./useProjectAgent";

type ProjectAgent = ReturnType<typeof useProjectAgent>;

export function useHubThreadResolution(updateTaskStatus: ProjectAgent["updateTaskStatus"]) {
  const { t } = useTranslation();
  const reopenErrorTitle = (row: GroupThreadRow) =>
    t(row.task ? "workspace:couldNotReopenTheTask" : "workspace:couldNotReopenTheThread");
  return {
    resolve: (row: GroupThreadRow) =>
      resolveHubThread({
        threadId: row.thread.id,
        task: row.task,
        updateTaskStatus,
        resolvedMessage: t("workspace:hubMarkedResolved"),
        resolveErrorTitle: t(
          row.task ? "workspace:couldNotMarkTheTaskResolved" : "workspace:couldNotArchiveTheThread",
        ),
        reopenErrorTitle: reopenErrorTitle(row),
      }),
    reopen: (row: GroupThreadRow) =>
      reopenHubThread({
        threadId: row.thread.id,
        task: row.task,
        updateTaskStatus,
        errorTitle: reopenErrorTitle(row),
      }),
  };
}

function forgetDeletedThread(hubProjectId: ProjectId, projectId: ProjectId, threadId: ThreadId) {
  useHubViewStateStore.getState().setWorkerPinned(hubProjectId, threadId, false);
  usePinnedThreadsStore.getState().unpinThread(threadId);
  const drafts = useComposerDraftStore.getState();
  drafts.clearDraftThread(threadId);
  drafts.clearProjectDraftThreadById(projectId, threadId);
  useTerminalStateStore.getState().clearTerminalState(threadId);
  useSplitViewStore.getState().removeThreadFromSplitViews(threadId);
  useTemporaryThreadStore.getState().clearTemporaryThread(threadId);
}

function useDeleteHubThread(projectId: ProjectId, onDeleted: (threadId: ThreadId) => void) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const removeWorktree = useMutation(
    gitRemoveWorktreeMutationOptions({ queryClient: useQueryClient() }),
  );
  const deleteThread = async (row: GroupThreadRow) => {
    const api = readNativeApi();
    if (!api) return;
    if (settings.confirmThreadDelete) {
      const confirmed = await api.dialogs.confirm(
        [
          t("workspace:deleteThread", { value0: row.thread.title }),
          t("common:thisPermanentlyClearsConversationHistoryForThisThread"),
        ].join("\n"),
      );
      if (!confirmed) return;
    }
    await deleteActiveThreadFromClient({
      threadId: row.thread.id,
      onDeleted: ({ thread }) => {
        forgetDeletedThread(projectId, thread.projectId, thread.id);
        onDeleted(thread.id);
      },
      removeWorktree: (worktree) => removeWorktree.mutateAsync(worktree),
    });
  };
  return (row: GroupThreadRow) => {
    void deleteThread(row).catch((cause: unknown) => {
      toastManager.add({
        type: "error",
        title: t("workspace:hubDeleteThreadFailed"),
        description: cause instanceof Error ? cause.message : undefined,
      });
    });
  };
}

interface RowMenuItem {
  readonly id: string;
  readonly label: string;
  readonly shortcut?: { readonly key: string; readonly glyph: string } | undefined;
  readonly destructive?: boolean;
  readonly run: () => void;
}

const letter = (key: string) => ({ key, glyph: key.toUpperCase() });

export interface HubThreadRowMenuProps {
  readonly projectId: ProjectId;
  readonly target: { readonly row: GroupThreadRow; readonly anchor: HubMenuAnchor } | null;
  readonly pinned: boolean;
  readonly attachmentsHidden: boolean;
  readonly hasAttachments: boolean;
  readonly onClose: () => void;
  readonly onTogglePin: (threadId: ThreadId) => void;
  readonly onToggleAttachments: (threadId: ThreadId) => void;
  readonly onResolve: (row: GroupThreadRow) => void;
  readonly onReopen: (row: GroupThreadRow) => void;
  readonly onOpenFullThread: (threadId: ThreadId) => void;
  readonly onOpenThreadSplit: (threadId: ThreadId) => void;
  readonly onDeleted: (threadId: ThreadId) => void;
}

export function HubThreadRowMenu(props: HubThreadRowMenuProps) {
  const { target, onClose } = props;
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState<GroupThreadRow | null>(null);
  const copyThreadId = useCopyThreadIdToClipboard();
  const deleteThread = useDeleteHubThread(props.projectId, props.onDeleted);
  const markThreadUnread = useStore((state) => state.markThreadUnread);
  const markThreadVisited = useStore((state) => state.markThreadVisited);
  const anchor = useMemo(() => {
    if (!target) return undefined;
    return target.anchor.kind === "button"
      ? target.anchor.element
      : createClientPointMenuAnchor(target.anchor);
  }, [target]);

  const buildGroups = (row: GroupThreadRow): RowMenuItem[][] => {
    const threadId = row.thread.id;
    const resolved = row.state === "resolved";
    const canMarkUnread = !resolved && row.thread.latestTurn?.completedAt != null;
    return [
      [
        ...(isMiniChatAvailable()
          ? [
              {
                id: "window",
                label: t("workspace:hubOpenNewWindow"),
                shortcut: letter("o"),
                run: () => popOutThreadInMiniChat(threadId),
              },
            ]
          : []),
        {
          id: "full",
          label: t("workspace:hubOpenFull"),
          run: () => props.onOpenFullThread(threadId),
        },
        {
          id: "split",
          label: t("workspace:openInSplitView"),
          run: () => props.onOpenThreadSplit(threadId),
        },
        {
          id: "copy-id",
          label: t("workspace:copyThreadID"),
          shortcut: letter("c"),
          run: () => copyThreadId(threadId),
        },
      ],
      [
        ...(row.unread
          ? [
              {
                id: "read",
                label: t("workspace:hubMarkAsRead"),
                shortcut: letter("u"),
                run: () => markThreadVisited(threadId),
              },
            ]
          : canMarkUnread
            ? [
                {
                  id: "unread",
                  label: t("workspace:hubMarkAsUnread"),
                  shortcut: letter("u"),
                  run: () => markThreadUnread(threadId),
                },
              ]
            : []),
        ...(props.hasAttachments && !resolved
          ? [
              {
                id: "attachments",
                label: t(
                  props.attachmentsHidden
                    ? "workspace:hubShowAttachments"
                    : "workspace:hubHideAttachments",
                ),
                run: () => props.onToggleAttachments(threadId),
              },
            ]
          : []),
        {
          id: "rename",
          label: t("workspace:hubRowRename"),
          shortcut: letter("r"),
          run: () => setRenaming(row),
        },
        {
          id: "pin",
          label: t(props.pinned ? "workspace:hubRowUnpin" : "workspace:hubRowPin"),
          shortcut: letter("p"),
          run: () => props.onTogglePin(threadId),
        },
        ...(!resolved
          ? [
              {
                id: "resolve",
                label: t("workspace:hubRowResolve"),
                shortcut: letter("a"),
                run: () => props.onResolve(row),
              },
            ]
          : row.canReopen
            ? [
                {
                  id: "reopen",
                  label: t("workspace:hubRowReopen"),
                  shortcut: letter("a"),
                  run: () => props.onReopen(row),
                },
              ]
            : []),
      ],
      [
        {
          id: "delete",
          label: t("workspace:hubRowDelete"),
          shortcut: { key: "backspace", glyph: "⌫" },
          destructive: true,
          run: () => deleteThread(row),
        },
      ],
    ];
  };

  const groups = target ? buildGroups(target.row) : [];
  const runShortcut = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const pressed = event.key.toLowerCase();
    const item = groups.flat().find((entry) => entry.shortcut?.key === pressed);
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
    item.run();
  };

  return (
    <>
      {target ? (
        <Menu open onOpenChange={(open) => !open && onClose()}>
          <HubMenuPopup
            anchor={anchor}
            align={target.anchor.kind === "button" ? "end" : "start"}
            sideOffset={target.anchor.kind === "button" ? 6 : 0}
            finalFocus={
              target.anchor.kind === "button" ? { current: target.anchor.element } : undefined
            }
            className="hub-threads-menu hub-threads-row-menu"
            onKeyDownCapture={runShortcut}
          >
            {groups.map((items, index) => (
              <MenuGroupItems key={items[0]?.id} items={items} separated={index > 0} />
            ))}
          </HubMenuPopup>
        </Menu>
      ) : null}
      {renaming ? (
        <RenameThreadDialog
          open
          currentTitle={renaming.thread.title}
          onOpenChange={(open) => !open && setRenaming(null)}
          onSave={async (newTitle) => {
            try {
              await dispatchThreadRename({
                threadId: renaming.thread.id,
                newTitle,
                unchangedTitles: [renaming.thread.title],
              });
            } catch (cause) {
              toastManager.add({
                type: "error",
                title: t("chat:toast_failedToRenameThread"),
                description: cause instanceof Error ? cause.message : undefined,
              });
            }
          }}
        />
      ) : null}
    </>
  );
}

function MenuGroupItems({
  items,
  separated,
}: {
  readonly items: readonly RowMenuItem[];
  readonly separated: boolean;
}) {
  return (
    <>
      {separated ? <MenuSeparator /> : null}
      {items.map((item) => (
        <MenuItem
          key={item.id}
          variant={item.destructive ? "destructive" : "default"}
          aria-keyshortcuts={item.shortcut?.key}
          onClick={item.run}
        >
          <span>{item.label}</span>
          {item.shortcut ? (
            <span aria-hidden className="hub-threads-menu-value">
              {item.shortcut.glyph}
            </span>
          ) : null}
        </MenuItem>
      ))}
    </>
  );
}
