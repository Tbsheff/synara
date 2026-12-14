import type { Mate, ContextMenuItem } from "@synara/contracts";
import { useLocation, useSearch } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { toastManager } from "~/components/ui/toast";
import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { THREAD_CONTEXT_MENU_ICONS } from "~/lib/contextMenuIcons";
import { EllipsisIcon, GlobeIcon, StopFilledIcon, ChatBubbleIcon } from "~/lib/icons";
import type { WorkspaceMateNotice } from "~/lib/hosts/workspaceFrame";
import {
  readAvailableWorkspaceNavigation,
  useWorkspaceSessions,
} from "~/lib/hosts/workspaceSessions";
import { readNativeApi } from "~/nativeApi";
import { useStore } from "~/store";
import {
  type SidebarMateEntry,
  openRemoteMate,
  remoteSelection,
  sidebarMateOrder,
} from "~/mates/remoteMates.logic";
import { isMateUnread, latestMateReplyAt } from "~/mates/mateUnread.logic";
import {
  askToRemoveMate,
  askToStopAllMates,
  setMatePinned,
  setMateUnread,
  stopMates,
} from "~/mates/matesActions";
import { selectedMate, matesRunningCount, tasksForMate } from "~/mates/matesState.logic";
import { useMatesStore } from "~/mates/matesStore";
import { describeMatesError } from "../matesErrors";
import { SidebarIconButton } from "../../SidebarIconButton";
import { SidebarSectionToolbar } from "../../SidebarSectionToolbar";
import { SidebarMetaChipStack } from "../../SidebarMetaChip";
import { SidebarMenuSubButton, SidebarMenuSubItem } from "../../ui/sidebar";
import { CaptainRow } from "../../SidebarGroupsSurface";
import { MateFace, mateMood } from "../MateFace";
import { useMateEditor } from "../editor/mateEditorStore";
import { useOpenMate } from "../matesNav";
import { useMateUnread } from "../useMateUnread";
import { SidebarUnreadCompletionGlyph } from "../../SidebarStatusTrailingGlyph";

type MateMenuAction = "open" | "edit" | "toggle-pin" | "toggle-unread" | "stop" | "remove";

type MenuPoint = { readonly x: number; readonly y: number };

/** What a mate's menu needs: the mate as listed, whether it reads unread (null where its
 * computer keeps no read marks), and what each action does on the mate's computer. */
interface MateMenuTarget {
  readonly mate: Pick<Mate, "id" | "kind" | "name" | "pinned" | "status">;
  readonly unread: boolean | null;
  readonly open: () => void;
  readonly edit: () => void;
  readonly setPinned: (pinned: boolean) => Promise<void>;
  readonly setUnread: (unread: boolean) => Promise<void>;
  readonly stop: () => Promise<void>;
  readonly remove: () => void;
}

/** A mate's actions in Synara's context menu (native on desktop), for a mate on any computer. */
function useMateMenuFor() {
  const { t } = useTranslation();
  return useCallback(
    (target: MateMenuTarget, at: MenuPoint) => {
      const api = readNativeApi();
      if (!api) return;
      const { mate, unread } = target;
      const main = mate.kind === "main";
      const items: ContextMenuItem<MateMenuAction>[] = [
        { id: "open", label: t("mates:open") },
        { id: "edit", label: t("matesEditor:edit"), icon: THREAD_CONTEXT_MENU_ICONS.rename },
        ...(main
          ? []
          : [
              {
                id: "toggle-pin" as const,
                label: mate.pinned ? t("mates:unpin") : t("mates:pin"),
                icon: THREAD_CONTEXT_MENU_ICONS.pin,
              },
            ]),
        ...(unread === null
          ? []
          : [
              {
                id: "toggle-unread" as const,
                label: unread ? t("mates:markRead") : t("mates:markUnread"),
                icon: THREAD_CONTEXT_MENU_ICONS.markUnread,
              },
            ]),
        ...(mate.status === "working" || mate.status === "waiting"
          ? [{ id: "stop" as const, label: t("mates:stop") }]
          : []),
        ...(main
          ? []
          : [
              {
                id: "remove" as const,
                label: t("matesEditor:remove"),
                icon: THREAD_CONTEXT_MENU_ICONS.delete,
                destructive: true,
                separatorBefore: true,
              },
            ]),
      ];
      void (async () => {
        const clicked = await api.contextMenu.show(items, at);
        try {
          switch (clicked) {
            case "open":
              target.open();
              return;
            case "edit":
              target.edit();
              return;
            case "toggle-pin":
              await target.setPinned(!mate.pinned);
              return;
            case "toggle-unread":
              await target.setUnread(!unread);
              return;
            case "stop":
              await target.stop();
              return;
            case "remove":
              target.remove();
              return;
            default:
              return;
          }
        } catch (error) {
          toastManager.add({ type: "error", title: describeMatesError(error) });
        }
      })();
    },
    [t],
  );
}

/** This computer's mate's menu. */
function useMateMenu() {
  const openMate = useOpenMate();
  const openEdit = useMateEditor((store) => store.openEdit);
  const showMenu = useMateMenuFor();
  return useCallback(
    (mate: Mate, at: MenuPoint) => {
      // Read marks only exist on a host that keeps them.
      const unread = useMatesStore.getState().data.messageState
        ? isMateUnread(mate, latestMateReplyAt(useStore.getState(), mate))
        : null;
      showMenu(
        {
          mate,
          unread,
          open: () => openMate(mate),
          edit: () => {
            openMate(mate);
            openEdit(mate.id);
          },
          setPinned: (pinned) => setMatePinned(mate, pinned),
          setUnread: (next) => setMateUnread(mate, next),
          stop: () => stopMates(mate),
          // The confirmation leaves its chat for SynMate's when it was open.
          remove: () => askToRemoveMate(mate),
        },
        at,
      );
    },
    [openMate, openEdit, showMenu],
  );
}

function showNotices(notices: readonly WorkspaceMateNotice[]): void {
  for (const notice of notices) toastManager.add(notice);
}

/** Another computer's mate's menu: the actions run on that computer; Edit and Remove show
 * there, on its Mates page. */
function useRemoteMateMenu() {
  const { t } = useTranslation();
  const showMenu = useMateMenuFor();
  return useCallback(
    (entry: RemoteMate, at: MenuPoint) => {
      const { mate, session } = entry;
      const actions = () => {
        const mates = readAvailableWorkspaceNavigation(session)?.mates;
        if (!mates) throw new Error(t("mates:remoteUnavailable", { host: entry.host }));
        return mates;
      };
      const openThere = () => openRemoteMate(entry);
      showMenu(
        {
          mate,
          unread: mate.unread,
          open: openThere,
          edit: () => {
            const mates = actions();
            openThere();
            mates.edit(mate.id);
          },
          // The other computer's frame may be hidden: its toasts show here.
          setPinned: (pinned) => actions().setPinned(mate.id, pinned).then(showNotices),
          setUnread: (unread) => actions().setUnread(mate.id, unread).then(showNotices),
          stop: () => actions().stop(mate.id).then(showNotices),
          remove: () => {
            const mates = actions();
            openThere();
            mates.remove(mate.id);
          },
        },
        at,
      );
    },
    [showMenu, t],
  );
}

function HostChip({ host }: { readonly host: string }) {
  return (
    <>
      <SidebarMetaChipStack
        chips={[
          {
            id: "host",
            tooltip: host,
            icon: <GlobeIcon className="text-sky-600 dark:text-sky-400" aria-hidden />,
          },
        ]}
      />
      <span className="sr-only">{host}</span>
    </>
  );
}

type RemoteMate = Extract<SidebarMateEntry, { readonly where: "remote" }>;

function isRemoteSelected(
  entry: RemoteMate,
  selection: ReturnType<typeof remoteSelection>,
): boolean {
  if (!selection) return false;
  if (selection.environmentId !== entry.session.host.executionScope.environmentId) return false;
  return selection.mateId === null
    ? entry.mate.kind === "main"
    : selection.mateId === entry.mate.id;
}
function HandoffRow({
  entry,
  selected,
  workerSelected = false,
  unread,
  onOpen,
  onMenu,
  children,
}: {
  entry: SidebarMateEntry;
  selected: boolean;
  workerSelected?: boolean;
  unread: boolean;
  onOpen: () => void;
  onMenu: (at: MenuPoint) => void;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(selected || workerSelected);
  const { mate } = entry;
  const host = entry.where === "remote" ? entry.host : null;
  return (
    <CaptainRow
      name={mate.name}
      label={t("workspace:open", { value0: host ? mate.name + " · " + host : mate.name })}
      title={[mate.role, t("mates:status_" + mate.status)].filter(Boolean).join(" · ")}
      active={selected}
      icon={
        <span className="hb">
          <MateFace mate={mate} size={16} mood={mateMood(mate.status)} />
        </span>
      }
      meta={
        <>
          {host ? <HostChip host={host} /> : null}
          {mate.status !== "waiting" && unread ? (
            <SidebarUnreadCompletionGlyph label={t("mates:unread")} />
          ) : null}
          {mate.status === "working" ? (
            <span
              className="size-1.5 rounded-full bg-sky-500"
              aria-label={t("mates:status_working")}
            />
          ) : null}
        </>
      }
      waiting={mate.status === "waiting"}
      onOpen={onOpen}
      onMenu={onMenu}
      expanded={expanded}
      onToggle={() => setExpanded(!expanded)}
      toolbar={
        <SidebarSectionToolbar placement="overlay" revealOnHover>
          <SidebarIconButton
            icon={EllipsisIcon}
            label={t("mates:mateActions", { name: mate.name })}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              onMenu({ x: rect.left, y: rect.bottom });
            }}
          />
        </SidebarSectionToolbar>
      }
    >
      {children}
    </CaptainRow>
  );
}

function LocalHandoffRow({
  entry,
  selected,
  activeTask,
}: {
  entry: Extract<SidebarMateEntry, { where: "here" }>;
  selected: boolean;
  activeTask: string | undefined;
}) {
  const { mate } = entry;
  const menu = useMateMenu();
  const open = useOpenMate();
  const unread = useMateUnread(mate);
  const tasks = useMatesStore((store) => store.data.tasks);
  const workers = useMemo(
    () => tasksForMate({ tasks }, mate.id).filter((task) => task.workerThreadId),
    [tasks, mate.id],
  );
  return (
    <HandoffRow
      entry={entry}
      selected={selected && !activeTask}
      workerSelected={selected && !!activeTask}
      unread={unread}
      onOpen={() => open(mate)}
      onMenu={(at) => menu(mate, at)}
    >
      {workers.length
        ? workers.map((task) => (
            <SidebarMenuSubItem key={task.id}>
              <SidebarMenuSubButton
                size="sm"
                render={<button type="button" />}
                isActive={selected && task.workerThreadId === activeTask}
                onClick={() => {
                  if (task.workerThreadId) open(mate, task.workerThreadId);
                }}
                className="w-full pl-7"
              >
                <ChatBubbleIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{task.title}</span>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))
        : null}
    </HandoffRow>
  );
}

export function HandoffCaptainRows() {
  const data = useMatesStore((store) => store.data);
  const sessions = useWorkspaceSessions();
  const order = useMemo(() => sidebarMateOrder(data.mates, sessions), [data.mates, sessions]);
  const search = useSearch({ strict: false }) as { mate?: string; task?: string };
  const location = useLocation({
    select: (current) => ({ pathname: current.pathname, searchStr: current.searchStr }),
  });
  const remote = remoteSelection(location.pathname, location.searchStr);
  const selected = location.pathname === "/mates" ? selectedMate(data, search.mate)?.id : null;
  const remoteMenu = useRemoteMateMenu();
  return (
    <>
      {[...order.tiles, ...order.rows].map((entry) =>
        entry.where === "here" ? (
          <LocalHandoffRow
            key={entry.mate.id}
            entry={entry}
            selected={entry.mate.id === selected}
            activeTask={search.task}
          />
        ) : (
          <HandoffRow
            key={entry.session.host.hostId + ":" + entry.mate.id}
            entry={entry}
            selected={isRemoteSelected(entry, remote)}
            unread={!!entry.mate.unread}
            onOpen={() => openRemoteMate(entry)}
            onMenu={(at) => remoteMenu(entry, at)}
          />
        ),
      )}
    </>
  );
}

export function StopHandoffsButton() {
  const { t } = useTranslation();
  const running = useMatesStore((store) => matesRunningCount(store.data));
  return running > 0 ? (
    <SidebarIconButton
      icon={StopFilledIcon}
      label={t("mates:stopAll")}
      tooltip={t("mates:stopAll")}
      tooltipSide="bottom"
      onClick={askToStopAllMates}
    />
  ) : null;
}
